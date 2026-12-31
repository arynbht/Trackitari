import "server-only";
import { and, asc, desc, eq, gte, isNotNull, isNull, lte, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { billedTime, clients, invoices, profiles, projects, timeEntries } from "@/db/schema";
import type { Earned } from "@/domain/bins";
import { PERIODS, periodFrom, type Period, type PeriodName } from "@/domain/period";
import { formatMinutes } from "@/domain/time";
import type { Member } from "./member";

const GROUPINGS = ["client", "project", "person"] as const;

export type Grouping = (typeof GROUPINGS)[number];

export type ReportRow = {
  id: string;
  name: string;
  /** Whose project it is. Empty unless the rows are projects. */
  detail: string;
  /** The client's colour, or null for a person. */
  color: string | null;
  minutes: number;
  billableMinutes: number;
  /** This and `hourCents` are zero for a member, who isn't shown what their hours are billed at. */
  earnedCents: number;
  /** The part of what was earned that is on a sent invoice. Zero for a member, who can't see invoices. */
  invoicedCents: number;
  /** What was earned over all the minutes, billable or not. */
  hourCents: number;
};

const asked = z.object({
  period: z.enum(PERIODS).catch("this-month"),
  by: z.enum(GROUPINGS).catch("client"),
});

/** The period and grouping the address asks for, for the page and its download alike. */
export function reportAsked(params: unknown, today: string): Period & { period: PeriodName; by: Grouping } {
  const { period, by } = asked.parse(params);
  return { period, by, ...periodFrom(period, today) };
}

const total = (value: SQL, when: SQL) => sql<number>`coalesce(sum(${value}) filter (where ${when}), 0)`.mapWith(Number);

/** Finished time in a period, most money first. The database's rules decide whose time that is. */
export async function report(tx: Db, member: Member, { from, to, by }: Period & { by: Grouping }) {
  const group = {
    client: { id: clients.id, name: clients.name, detail: sql<string>`''`, color: clients.color, keys: [clients.id] },
    project: {
      id: projects.id,
      name: projects.name,
      detail: clients.name,
      color: clients.color,
      keys: [projects.id, clients.id],
    },
    person: {
      id: timeEntries.userId,
      name: sql<string>`coalesce(nullif(${profiles.name}, ''), ${profiles.email}, 'Someone who left')`,
      detail: sql<string>`''`,
      color: sql<null>`null`,
      keys: [timeEntries.userId, profiles.id],
    },
  }[by];
  const worth = sql`round(${timeEntries.chargeMinutes}::numeric * ${timeEntries.rateCents} / 60)`;
  const minutes = total(sql`${timeEntries.minutes}`, sql`true`);
  const earnedCents = total(worth, sql`${timeEntries.billable}`);

  const rows = await tx
    .select({
      id: group.id,
      name: group.name,
      detail: group.detail,
      color: group.color,
      minutes,
      billableMinutes: total(sql`${timeEntries.minutes}`, sql`${timeEntries.billable}`),
      earnedCents,
      invoicedCents: total(worth, sql`${timeEntries.billable} and ${invoices.id} is not null`),
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(profiles, eq(profiles.id, timeEntries.userId))
    .leftJoin(billedTime, and(eq(billedTime.timeEntryId, timeEntries.id), isNull(billedTime.releasedAt)))
    .leftJoin(invoices, and(eq(invoices.id, billedTime.invoiceId), isNotNull(invoices.sentAt)))
    .where(
      and(
        eq(timeEntries.workspaceId, member.workspaceId),
        isNotNull(timeEntries.minutes),
        gte(timeEntries.workDate, from),
        lte(timeEntries.workDate, to),
      ),
    )
    .groupBy(...group.keys)
    .orderBy(desc(earnedCents), desc(minutes), asc(group.name));

  if (!member.canManage) {
    return rows
      .map((row): ReportRow => ({ ...row, earnedCents: 0, invoicedCents: 0, hourCents: 0 }))
      .sort((a, b) => b.minutes - a.minutes);
  }
  return rows.map((row): ReportRow => ({ ...row, hourCents: Math.round((row.earnedCents * 60) / row.minutes) }));
}

/** What each day of a period earned, client by client, for the picture at the top of the page. */
export async function earnedByDay(tx: Db, member: Member, { from, to }: Period): Promise<Earned[]> {
  if (!member.canManage) return [];
  return tx
    .select({
      date: timeEntries.workDate,
      clientId: clients.id,
      clientName: clients.name,
      color: clients.color,
      cents: sql<number>`sum(round(${timeEntries.chargeMinutes}::numeric * ${timeEntries.rateCents} / 60))`.mapWith(
        Number,
      ),
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .where(
      and(
        eq(timeEntries.workspaceId, member.workspaceId),
        eq(timeEntries.billable, true),
        isNotNull(timeEntries.minutes),
        gte(timeEntries.workDate, from),
        lte(timeEntries.workDate, to),
      ),
    )
    .groupBy(timeEntries.workDate, clients.id);
}

const plain = (cents: number) => (cents / 100).toFixed(2);

/** A spreadsheet runs a cell that starts like a formula, so such a cell is marked as text. */
function cell(text: string): string {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

const NAMED: Record<Grouping, string> = { client: "Client", project: "Project", person: "Person" };

/** The page's rows as CSV. */
export function toCsv(
  rows: ReportRow[],
  { by, currency, canManage }: { by: Grouping; currency: string; canManage: boolean },
): string {
  type Column = [string, (row: ReportRow) => string];
  const money: Column[] = [
    [`Earned (${currency})`, (row) => plain(row.earnedCents)],
    [`Invoiced (${currency})`, (row) => plain(row.invoicedCents)],
    [`Earned per hour (${currency})`, (row) => plain(row.hourCents)],
  ];
  const columns: Column[] = [
    [NAMED[by], (row) => row.name],
    ...(by === "project" ? [["Client", (row: ReportRow) => row.detail] as Column] : []),
    ["Hours", (row) => formatMinutes(row.minutes)],
    ["Billable hours", (row) => formatMinutes(row.billableMinutes)],
    ...(canManage ? money : []),
  ];
  const lines = [columns.map(([title]) => title), ...rows.map((row) => columns.map(([, value]) => value(row)))];
  return lines.map((line) => `${line.map(cell).join(",")}\r\n`).join("");
}
