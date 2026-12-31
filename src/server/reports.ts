import "server-only";
import { z } from "zod";
import type { Db } from "@/db/client";
import type { Earned } from "@/domain/bins";
import type { Period } from "@/domain/period";
import { sheetCsv, type Cell, type Sheet } from "@/domain/sheet";
import { saySpan, spanFrom, type Span } from "@/domain/span";
import type { Member } from "./member";
import { earnings, type Earning } from "./reports/earnings";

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

/** The time and grouping the address asks for, for the page and its download alike. */
export function reportAsked(params: unknown, today: string): Span & { by: Grouping } {
  const { by } = z.object({ by: z.enum(GROUPINGS).catch("client") }).parse(params);
  return { by, ...spanFrom(params, today) };
}

const ABOUT: Record<Grouping, (row: Earning) => Pick<ReportRow, "id" | "name" | "detail" | "color">> = {
  client: (row) => ({ id: row.clientId, name: row.clientName, detail: "", color: row.color }),
  project: (row) => ({ id: row.projectId, name: row.projectName, detail: row.clientName, color: row.color }),
  person: (row) => ({ id: row.personId, name: row.personName, detail: "", color: null }),
};

/** Finished time and invoiced prices in a period, most money first. The database's rules decide whose time that is. */
export async function report(
  tx: Db,
  member: Member,
  { from, to, by }: Period & { by: Grouping },
): Promise<ReportRow[]> {
  const rows = new Map<string, ReportRow>();
  for (const earning of await earnings(tx, member, { from, to })) {
    const about = ABOUT[by](earning);
    const row = rows.get(about.id) ?? {
      ...about,
      minutes: 0,
      billableMinutes: 0,
      earnedCents: 0,
      invoicedCents: 0,
      hourCents: 0,
    };
    row.minutes += earning.minutes;
    row.billableMinutes += earning.billableMinutes;
    row.earnedCents += earning.earnedCents;
    row.invoicedCents += earning.invoicedCents;
    row.hourCents = row.minutes ? Math.round((row.earnedCents * 60) / row.minutes) : 0;
    rows.set(about.id, row);
  }
  return [...rows.values()].sort(
    (a, b) => b.earnedCents - a.earnedCents || b.minutes - a.minutes || a.name.localeCompare(b.name),
  );
}

/** What each day of a period earned, client by client, for the picture at the top of the page. */
export async function earnedByDay(tx: Db, member: Member, { from, to }: Period): Promise<Earned[]> {
  if (!member.canManage) return [];
  return (await earnings(tx, member, { from, to })).map((row) => ({
    date: row.day,
    clientId: row.clientId,
    clientName: row.clientName,
    color: row.color,
    cents: row.earnedCents,
  }));
}

const NAMED: Record<Grouping, string> = { client: "Client", project: "Project", person: "Person" };

export const HOW_EARNED =
  "A fixed price counts on the day it is invoiced, and not by the hour. A credit comes off the work it was for.";

type Shown = { by: Grouping; currency: string; canManage: boolean };

/** The page's rows, for a file. */
export function earnedSheet(rows: ReportRow[], { by, currency, canManage }: Shown, span?: Span): Sheet {
  const detail = by === "project";
  return {
    title: `${canManage ? "Earned" : "Hours"} ${span ? saySpan(span) : ""}, by ${by}`,
    about: canManage ? [HOW_EARNED] : [],
    days: span ? [span.from, span.to] : [],
    currency,
    groups: [],
    columns: [
      { name: NAMED[by], kind: "text" },
      ...(detail ? [{ name: "Client", kind: "text" as const }] : []),
      { name: "Hours", kind: "hours" },
      { name: "Billable hours", kind: "hours" },
      ...(canManage ? ["Earned", "Invoiced", "Earned per hour"].map((name) => ({ name, kind: "money" as const })) : []),
    ],
    sections: [
      {
        group: [],
        rows: rows.map((row) => ({
          key: row.id,
          cells: [
            row.name,
            ...(detail ? [row.detail] : []),
            row.minutes,
            row.billableMinutes,
            ...(canManage ? [row.earnedCents, row.invoicedCents, row.hourCents] : ([] as Cell[])),
          ],
        })),
      },
    ],
  };
}

/** The page's rows as CSV. */
export const toCsv = (rows: ReportRow[], shown: Shown): string => sheetCsv(earnedSheet(rows, shown));
