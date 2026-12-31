import "server-only";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { billedTime, clients, imports, projects, timeEntries } from "@/db/schema";
import { instantAt } from "@/domain/time";
import { Refusal } from "./action";
import { now } from "./clock";
import type { Member } from "./member";

const MOST_ROWS = 5000;
/** Postgres takes a limited number of values in one statement. */
const ROWS_AT_ONCE = 500;
const COLORS = ["sun", "coral", "sky", "mint", "lilac", "sand"] as const;

const name = z.string().trim().max(160, "A client or project name in the file is too long.");

/** A row as the page sends it. Anything else in it, such as a rate, is dropped. */
const importRow = z.object({
  line: z.number().int().positive(),
  date: z.iso.date().refine((date) => date >= "1970-01-01", "A date in the file is before 1970."),
  client: name.min(1, "A row in the file has no client."),
  project: name.transform((text) => text || "General"),
  note: z.string().trim().max(2000, "A note in the file is too long."),
  minutes: z.number().int().min(1).max(1440),
  start: z.number().int().min(0).max(1439).nullable(),
});

export const importRows = z
  .array(importRow)
  .min(1, "There are no rows to bring in.")
  .max(MOST_ROWS, "A file can bring in at most 5,000 rows.");

export type ImportRow = z.output<typeof importRow>;

export type Preview = {
  count: number;
  minutes: number;
  newClients: string[];
  newProjects: { client: string; project: string }[];
  /** The lines of rows whose day, project, minutes and note are already logged. */
  alreadyThere: number[];
};

export type PastImport = {
  id: string;
  fileName: string;
  rowCount: number;
  /** What is still logged from it. */
  minutes: number;
  createdAt: Date;
  undoneAt: Date | null;
};

export type ClientNames = { name: string; projects: string[] };

function refuseUnlessManager(member: Member) {
  if (!member.canManage) throw new Refusal("Only an owner or a manager can bring in a file.");
}

const same = (text: string) => text.toLowerCase();

const projectKey = (clientId: string, project: string) => `${clientId}/${same(project)}`;

/** Every client and project, found by name whatever its case. */
async function existing(tx: Db, workspaceId: string) {
  const clientRows = await tx
    .select({ id: clients.id, name: clients.name })
    .from(clients)
    .where(eq(clients.workspaceId, workspaceId))
    .orderBy(clients.name);
  const projectRows = await tx
    .select({ id: projects.id, clientId: projects.clientId, name: projects.name, billable: projects.billable })
    .from(projects)
    .where(eq(projects.workspaceId, workspaceId))
    .orderBy(projects.name);
  return {
    clients: new Map(clientRows.map((client) => [same(client.name), client])),
    projects: new Map(projectRows.map((project) => [projectKey(project.clientId, project.name), project])),
  };
}

type Existing = Awaited<ReturnType<typeof existing>>;

export async function clientNames(tx: Db, member: Member): Promise<ClientNames[]> {
  const found = await existing(tx, member.workspaceId);
  const all = [...found.projects.values()];
  return [...found.clients.values()].map((client) => ({
    name: client.name,
    projects: all.filter((project) => project.clientId === client.id).map((project) => project.name),
  }));
}

export async function previewImport(tx: Db, member: Member, rows: ImportRow[]): Promise<Preview> {
  refuseUnlessManager(member);
  const found = await existing(tx, member.workspaceId);
  return {
    count: rows.length,
    minutes: rows.reduce((sum, row) => sum + row.minutes, 0),
    ...namesToCreate(found, rows),
    alreadyThere: alreadyLogged(found, await loggedTimes(tx, member.workspaceId), rows),
  };
}

/** Each new name once, spelled as the first row that has it spells it. */
function namesToCreate(found: Existing, rows: ImportRow[]) {
  const newClients = new Map<string, string>();
  const newProjects = new Map<string, { client: string; project: string }>();
  for (const row of rows) {
    const client = found.clients.get(same(row.client));
    if (!client && !newClients.has(same(row.client))) newClients.set(same(row.client), row.client);
    if (client && found.projects.has(projectKey(client.id, row.project))) continue;
    const key = JSON.stringify([same(row.client), same(row.project)]);
    const clientName = client?.name ?? newClients.get(same(row.client))!;
    if (!newProjects.has(key)) newProjects.set(key, { client: clientName, project: row.project });
  }
  return { newClients: [...newClients.values()], newProjects: [...newProjects.values()] };
}

const timeKey = (date: string, projectId: string, minutes: number, note: string) =>
  JSON.stringify([date, projectId, minutes, note]);

/** How many finished entries there are of each day, project, length and note. */
async function loggedTimes(tx: Db, workspaceId: string) {
  const rows = await tx
    .select({
      date: timeEntries.workDate,
      projectId: timeEntries.projectId,
      minutes: timeEntries.minutes,
      note: timeEntries.note,
    })
    .from(timeEntries)
    .where(and(eq(timeEntries.workspaceId, workspaceId), sql`${timeEntries.minutes} is not null`));
  const times = new Map<string, number>();
  for (const { date, projectId, minutes, note } of rows) {
    const key = timeKey(date, projectId, minutes!, note);
    times.set(key, (times.get(key) ?? 0) + 1);
  }
  return times;
}

/** One logged entry accounts for one row, so a second identical row still counts as new. */
function alreadyLogged(found: Existing, logged: Map<string, number>, rows: ImportRow[]): number[] {
  const lines: number[] = [];
  for (const row of rows) {
    const client = found.clients.get(same(row.client));
    const project = client && found.projects.get(projectKey(client.id, row.project));
    if (!project) continue;
    const key = timeKey(row.date, project.id, row.minutes, row.note);
    const left = logged.get(key) ?? 0;
    if (!left) continue;
    lines.push(row.line);
    logged.set(key, left - 1);
  }
  return lines;
}

/** Run it in one transaction: a row the database refuses then takes everything back with it. */
export async function runImport(tx: Db, member: Member, fileName: string, rows: ImportRow[]): Promise<string> {
  refuseUnlessManager(member);
  const [made] = await tx
    .insert(imports)
    .values({
      workspaceId: member.workspaceId,
      createdBy: member.userId,
      fileName,
      rowCount: rows.length,
      createdAt: now(),
    })
    .returning({ id: imports.id });
  if (!made) throw new Error("The import was not saved");
  const projectOf = await addMissingNames(tx, member.workspaceId, rows);
  const entries = rows.map((row) => {
    const project = projectOf(row);
    const startedAt = row.start === null ? null : instantAt(row.date, row.start, member.timezone);
    return {
      workspaceId: member.workspaceId,
      userId: member.userId,
      projectId: project.id,
      billable: project.billable,
      workDate: row.date,
      minutes: row.minutes,
      startedAt,
      endedAt: startedAt && new Date(startedAt.getTime() + row.minutes * 60_000),
      note: row.note,
      source: "import" as const,
      sourceLabel: `From ${fileName}`,
      importId: made.id,
    };
  });
  for (let at = 0; at < entries.length; at += ROWS_AT_ONCE) {
    await tx.insert(timeEntries).values(entries.slice(at, at + ROWS_AT_ONCE));
  }
  return made.id;
}

/** Adds the clients and projects the rows name and the workspace lacks. Returns how to find a row's project. */
async function addMissingNames(tx: Db, workspaceId: string, rows: ImportRow[]) {
  const found = await existing(tx, workspaceId);
  const projectOf = (row: ImportRow) =>
    found.projects.get(projectKey(found.clients.get(same(row.client))!.id, row.project));
  for (const row of rows) {
    if (!found.clients.has(same(row.client))) {
      const color = COLORS[found.clients.size % COLORS.length];
      const [client] = await tx
        .insert(clients)
        .values({ workspaceId, name: row.client, color })
        .returning({ id: clients.id, name: clients.name });
      found.clients.set(same(row.client), client!);
    }
    if (!projectOf(row)) {
      const clientId = found.clients.get(same(row.client))!.id;
      const [project] = await tx
        .insert(projects)
        .values({ workspaceId, clientId, name: row.project })
        .returning({ id: projects.id, clientId: projects.clientId, name: projects.name, billable: projects.billable });
      found.projects.set(projectKey(clientId, row.project), project!);
    }
  }
  return (row: ImportRow) => projectOf(row)!;
}

/** Every file brought in, the newest first. */
export async function listImports(tx: Db, member: Member): Promise<PastImport[]> {
  return tx
    .select({
      id: imports.id,
      fileName: imports.fileName,
      rowCount: imports.rowCount,
      minutes: sql<number>`coalesce(sum(${timeEntries.minutes}), 0)`.mapWith(Number),
      createdAt: imports.createdAt,
      undoneAt: imports.undoneAt,
    })
    .from(imports)
    .leftJoin(timeEntries, eq(timeEntries.importId, imports.id))
    .where(eq(imports.workspaceId, member.workspaceId))
    .groupBy(imports.id)
    .orderBy(desc(imports.createdAt));
}

/** Removes the file's hours. The clients and projects it added stay. */
export async function undoImport(tx: Db, member: Member, id: string): Promise<void> {
  refuseUnlessManager(member);
  const marked = await tx
    .update(imports)
    .set({ undoneAt: now() })
    .where(and(eq(imports.id, id), eq(imports.workspaceId, member.workspaceId), isNull(imports.undoneAt)))
    .returning({ id: imports.id });
  if (!marked.length) throw new Refusal("That file is already undone. Reload the page.");
  await refuseBilled(tx, id);
  await tx.delete(timeEntries).where(eq(timeEntries.importId, id));
}

/** A voided invoice counts too: the database keeps the record of the hours it billed. */
async function refuseBilled(tx: Db, importId: string) {
  const [counts] = await tx
    .select({
      total: sql<number>`count(distinct ${timeEntries.id})`.mapWith(Number),
      billed: sql<number>`count(distinct ${billedTime.timeEntryId})`.mapWith(Number),
    })
    .from(timeEntries)
    .leftJoin(billedTime, eq(billedTime.timeEntryId, timeEntries.id))
    .where(eq(timeEntries.importId, importId));
  if (!counts?.billed) return;
  const { total, billed } = counts;
  const rows = total === 1 ? "row" : "rows";
  const are = billed === 1 ? "is" : "are";
  throw new Refusal(`${billed} of the ${total} ${rows} from this file ${are} on an invoice, so it can't be undone.`);
}
