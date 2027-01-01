import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { instantAt } from "@/domain/time";
import type { Tx } from "./db";
import type { Me } from "./me";
import { addMissingNames, existingNames, findProject, sameName, type Existing } from "./import-names";
import { Refusal } from "./refusal";
import { clients, imports, projects, timeEntries } from "./schema";

export const MOST_ROWS = 5000;
/** SQLite takes a limited number of values in one statement. */
const ROWS_AT_ONCE = 200;

const name = z.string().trim().min(1).max(160, "A client or project name in the file is too long.");

/** A row as the page sends it. Anything else in it is dropped. */
const importRow = z.object({
  line: z.number().int().positive(),
  /** What the row is known by, so it never comes in twice. */
  key: z.string().min(1),
  date: z.iso.date().refine((date) => date >= "1970-01-01", "A date in the file is before 1970."),
  client: name,
  project: name,
  note: z.string().trim().max(2000, "A note in the file is too long."),
  minutes: z.number().int().min(1).max(1440),
  start: z.number().int().min(0).max(1439).nullable(),
  billable: z.boolean(),
  billed: z.boolean(),
  /** What the file says an hour of it cost. Null for the rate the project has here. */
  rateCents: z.number().int().positive().nullable(),
});

export const importRows = z
  .array(importRow)
  .min(1, "There are no rows to bring in.")
  .max(MOST_ROWS, "A file can bring in at most 5,000 rows.");

export type ImportRow = z.output<typeof importRow>;

export type Preview = {
  newClients: string[];
  newProjects: { client: string; project: string }[];
  /** The lines of rows that are here already, from a file or written by hand. */
  alreadyThere: number[];
  /** The lines of rows on a project that isn't charged by the hour. */
  notCharged: number[];
};

export async function previewImport(tx: Tx, rows: ImportRow[]): Promise<Preview> {
  const found = await existingNames(tx);
  const notCharged = rows.filter((row) => findProject(found, row)?.billable === false).map((row) => row.line);
  return { ...namesToCreate(found, rows), alreadyThere: await alreadyHere(tx, found, rows), notCharged };
}

/** Each new name once, spelled as the first row that has it spells it. */
function namesToCreate(found: Existing, rows: ImportRow[]) {
  const newClients = new Map<string, string>();
  const newProjects = new Map<string, { client: string; project: string }>();
  for (const row of rows) {
    const client = found.clients.get(sameName(row.client));
    if (!client && !newClients.has(sameName(row.client))) newClients.set(sameName(row.client), row.client);
    if (findProject(found, row)) continue;
    const key = JSON.stringify([sameName(row.client), sameName(row.project)]);
    const clientName = client?.name ?? newClients.get(sameName(row.client))!;
    if (!newProjects.has(key)) newProjects.set(key, { client: clientName, project: row.project });
  }
  return { newClients: [...newClients.values()], newProjects: [...newProjects.values()] };
}

const timeKey = (date: string, projectId: string, minutes: number, note: string) =>
  JSON.stringify([date, projectId, minutes, note]);

/**
 * A row is here when it came in before, whatever was changed since. So is one with the same day, project,
 * length and note as an entry, and each entry accounts for one row: a second row alike still counts as new.
 */
async function alreadyHere(tx: Tx, found: Existing, rows: ImportRow[]): Promise<number[]> {
  const logged = await tx
    .select({
      date: timeEntries.workDate,
      projectId: timeEntries.projectId,
      minutes: timeEntries.minutes,
      note: timeEntries.note,
      key: timeEntries.importRow,
    })
    .from(timeEntries)
    .where(isNotNull(timeEntries.minutes));
  const wanted = new Set(rows.map((row) => row.key));
  const keys = new Set(logged.map((entry) => entry.key));
  const left = new Map<string, number>();
  for (const { date, projectId, minutes, note, key } of logged) {
    if (key && wanted.has(key)) continue;
    const time = timeKey(date, projectId, minutes!, note);
    left.set(time, (left.get(time) ?? 0) + 1);
  }
  return rows.flatMap((row) => {
    if (keys.has(row.key)) return [row.line];
    const project = findProject(found, row);
    const time = project && timeKey(row.date, project.id, row.minutes, row.note);
    const same = time ? (left.get(time) ?? 0) : 0;
    if (!time || !same) return [];
    left.set(time, same - 1);
    return [row.line];
  });
}

/** Brings in every row that isn't here already, with the clients and projects they name. */
export async function importHours(
  tx: Tx,
  me: Me,
  { fileName, rows, allBilled }: { fileName: string; rows: ImportRow[]; allBilled: boolean },
  now: Date,
): Promise<{ rows: number; minutes: number }> {
  const here = new Set(await alreadyHere(tx, await existingNames(tx), rows));
  const fresh = rows.filter((row) => !here.has(row.line));
  if (!fresh.length) throw new Refusal("Every row in this file is here already.");
  const importId = await addImport(tx, "hours", fileName, fresh.length, now);
  const projectOf = await addMissingNames(tx, fresh, importId, now);
  const entries = fresh.map((row) => {
    const project = projectOf(row);
    const startedAt = row.start === null ? null : instantAt(row.date, row.start, me.timezone);
    return {
      projectId: project.id,
      billable: project.billable && row.billable,
      workDate: row.date,
      minutes: row.minutes,
      startedAt,
      endedAt: startedAt && new Date(startedAt.getTime() + row.minutes * 60_000),
      note: row.note,
      source: "import" as const,
      sourceLabel: `From ${fileName}`,
      importId,
      importRow: row.key,
      createdAt: now,
    };
  });
  for (let at = 0; at < entries.length; at += ROWS_AT_ONCE) {
    await tx.insert(timeEntries).values(entries.slice(at, at + ROWS_AT_ONCE));
  }
  await priceAsInFile(
    tx,
    importId,
    fresh.filter((row) => projectOf(row).billable && row.billable),
  );
  const billed = fresh.filter((row) => allBilled || row.billed).map((row) => row.key);
  await changeRows(tx, importId, billed, { billedElsewhere: true });
  return { rows: fresh.length, minutes: fresh.reduce((sum, row) => sum + row.minutes, 0) };
}

/** After the rows are in, because the database prices an entry at the project's own rate as it arrives. */
async function priceAsInFile(tx: Tx, importId: string, rows: ImportRow[]) {
  const keysAt = new Map<number, string[]>();
  for (const { rateCents, key } of rows) {
    if (rateCents === null) continue;
    const keys = keysAt.get(rateCents);
    if (keys) keys.push(key);
    else keysAt.set(rateCents, [key]);
  }
  for (const [rateCents, keys] of keysAt) await changeRows(tx, importId, keys, { rateCents });
}

/**
 * Marking rows billed comes last, because the database then locks them. Time that isn't billable is marked
 * too: behind a fixed price it would be to bill once the price is gone.
 */
async function changeRows(
  tx: Tx,
  importId: string,
  keys: string[],
  change: { rateCents: number } | { billedElsewhere: true },
) {
  for (let at = 0; at < keys.length; at += ROWS_AT_ONCE) {
    await tx
      .update(timeEntries)
      .set(change)
      .where(
        and(eq(timeEntries.importId, importId), inArray(timeEntries.importRow, keys.slice(at, at + ROWS_AT_ONCE))),
      );
  }
}

export async function addImport(
  tx: Tx,
  kind: "hours" | "clients",
  fileName: string,
  rowCount: number,
  now: Date,
): Promise<string> {
  const [made] = await tx
    .insert(imports)
    .values({ kind, fileName: fileName.slice(0, 255), rowCount, createdAt: now })
    .returning({ id: imports.id });
  if (!made) throw new Error("The import was not saved");
  return made.id;
}

export type PastImport = {
  id: string;
  kind: "hours" | "clients";
  fileName: string;
  rowCount: number;
  /** What is still logged from it. */
  minutes: number;
  createdAt: Date;
  undone: boolean;
};

/** Every file brought in, the newest first. */
export async function listImports(tx: Tx): Promise<PastImport[]> {
  const rows = await tx
    .select({ file: imports, minutes: sql<number>`coalesce(sum(${timeEntries.minutes}), 0)` })
    .from(imports)
    .leftJoin(timeEntries, eq(timeEntries.importId, imports.id))
    .groupBy(imports.id)
    .orderBy(desc(imports.createdAt));
  return rows.map(({ file: { undoneAt, ...file }, minutes }) => ({ ...file, minutes, undone: undoneAt !== null }));
}

/** Takes out the file's hours, then the clients and projects it added that nothing else has come to use. */
export async function undoImport(tx: Tx, id: string, now: Date): Promise<void> {
  const marked = await tx
    .update(imports)
    .set({ undoneAt: now })
    .where(and(eq(imports.id, id), isNull(imports.undoneAt)))
    .returning({ id: imports.id });
  if (!marked.length) throw new Refusal("That file is already undone.");
  await refuseInvoiced(tx, id);
  await tx.update(timeEntries).set({ billedElsewhere: false }).where(eq(timeEntries.importId, id));
  await tx.delete(timeEntries).where(eq(timeEntries.importId, id));
  await tx.delete(projects).where(and(eq(projects.importId, id), await unused(tx, "projects")));
  await tx.delete(clients).where(and(eq(clients.importId, id), await unused(tx, "clients")));
}

async function refuseInvoiced(tx: Tx, importId: string) {
  const [counts] = await tx
    .select({
      total: sql<number>`count(*)`,
      billed: sql<number>`count(*) filter (where ${timeEntries.id} in (select time_entry_id from billed_time))`,
    })
    .from(timeEntries)
    .where(eq(timeEntries.importId, importId));
  if (!counts?.billed) return;
  const { total, billed } = counts;
  const are = billed === 1 ? "is" : "are";
  throw new Refusal(
    `${billed} of the ${total} rows from this file ${are} on an invoice, so it can't be undone. Cancel the invoice first.`,
  );
}

/** That no row of any table points at it. The database is asked which tables can. */
async function unused(tx: Tx, table: "projects" | "clients") {
  const pointing = await tx.all<[string, string]>(
    sql`select m.name, f."from" from sqlite_schema m, pragma_foreign_key_list(m.name) f
      where m.type = 'table' and f."table" = ${table} order by 1, 2`,
  );
  const here = table === "projects" ? projects.id : clients.id;
  return and(
    ...pointing.map(
      ([from, column]) =>
        sql`${here} not in (select ${sql.identifier(column)} from ${sql.identifier(from)} where ${sql.identifier(column)} is not null)`,
    ),
  );
}
