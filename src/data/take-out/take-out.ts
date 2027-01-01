import { asc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { payLines } from "@/domain/bank";
import { localDate } from "@/domain/time";
import { pathGiver, type ZipFile } from "@/domain/zip";
import { loadBank } from "../bank";
import type { Tx } from "../db";
import { openFile } from "../files";
import type { Me } from "../me";
import { clients, expenses, files, projects } from "../schema";
import { loadSettings } from "../settings";
import { estimateSheets } from "./estimates";
import { moneySheets } from "./money";
import { dayIn, money, sheet } from "./sheet";
import { workSheets } from "./work";

/**
 * Everything the person put in: a CSV for each kind of thing, and the files themselves. What the tools saw
 * and the addresses of calendars stay out, because a zip is easily sent on.
 */
export async function takeOut(tx: Tx, me: Me, now: Date): Promise<ZipFile[]> {
  return [
    await detailSheet(tx),
    ...(await workSheets(tx, me)),
    ...(await estimateSheets(tx, me, now)),
    ...(await moneySheets(tx, me, now)),
    ...(await keptFiles(tx, me)),
  ];
}

async function detailSheet(tx: Tx): Promise<ZipFile> {
  const mine = await loadSettings(tx);
  const rows: [string, string][] = [
    ["Business", mine.name],
    ["Your name", mine.person],
    ["Email", mine.email],
    ["Address", mine.address],
    ["Currency", mine.currency],
    ["Time zone", mine.timezone],
    ["Hourly rate", money(mine.rateCents)],
    ["Days to pay", String(mine.paymentTermsDays)],
    ...payLines(await loadBank(tx)),
  ];
  return sheet(
    "Your details",
    [
      ["What", ([what]) => what],
      ["Value", ([, value]) => value],
    ],
    rows,
  );
}

/** Receipts by the day and what they were for, and the other files under their client. */
async function keptFiles(tx: Tx, { timezone }: Me): Promise<ZipFile[]> {
  const spentFor = alias(clients, "spent_for");
  const rows = await tx
    .select({
      id: files.id,
      name: files.name,
      createdAt: files.createdAt,
      client: sql<string>`coalesce(${clients.name}, ${spentFor.name}, '')`,
      project: sql<string>`coalesce(${projects.name}, '')`,
      spentOn: expenses.spentOn,
      description: expenses.description,
    })
    .from(files)
    .leftJoin(expenses, eq(expenses.id, files.expenseId))
    .leftJoin(clients, eq(clients.id, files.clientId))
    .leftJoin(spentFor, eq(spentFor.id, expenses.clientId))
    .leftJoin(projects, sql`${projects.id} = coalesce(${files.projectId}, ${expenses.projectId})`)
    .orderBy(asc(expenses.spentOn), asc(files.createdAt), asc(files.id));
  const pathFor = pathGiver();
  const placed = rows.map((row) => ({
    ...row,
    path:
      row.spentOn === null
        ? pathFor(["Files", row.client], row.name)
        : pathFor(["Receipts"], `${row.spentOn} ${row.description}${/\.[^. ]+$/.exec(row.name)?.[0] ?? ""}`),
  }));
  const contents: ZipFile[] = [];
  for (const { id, path } of placed) contents.push([path, (await openFile(tx, id)).bytes]);
  return [
    sheet(
      "Files",
      [
        ["File", ({ path }) => path],
        ["Name", ({ name }) => name],
        ["Client", ({ client }) => client],
        ["Project", ({ project }) => project],
        ["Receipt for", ({ description }) => description ?? ""],
        ["Added", ({ createdAt }) => dayIn(timezone)(createdAt)],
      ],
      placed,
    ),
    ...contents,
  ];
}

export const takeOutName = (me: Me, now: Date): string => `Trackitari ${localDate(now, me.timezone)}.zip`;
