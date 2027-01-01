import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { Earned } from "@/domain/bins";
import { formatMoney } from "@/domain/money";
import { monthName } from "@/domain/client-sky";
import { type Row, type Sheet } from "@/domain/sheet";
import { saySpan, spanOnPaper, type Span } from "@/domain/span";
import { formatMinutes } from "@/domain/time";
import { usualRate } from "../budgets";
import type { Tx } from "../db";
import type { Me } from "../me";
import { clients, projects, timeEntries } from "../schema";
import { earnings, hasBilledBefore, type Earning } from "./earnings";
import { NAMED, type EarnedAsked, type EarnedRow, type Grouping } from "./grouping";
import { hasOtherCurrency, leftOut } from "./invoices-around";
import { leftAfterExpenses, type Left } from "./left";

type About = Pick<EarnedRow, "key" | "name" | "detail" | "color" | "href">;

const OWN_COSTS: About = { key: "own", name: "Your own costs", detail: "", color: null, href: "/money/expenses" };

const ABOUT: Record<Grouping, (row: Earning) => About> = {
  client: ({ clientId, clientName, color }) =>
    clientId ? { key: clientId, name: clientName, detail: "", color, href: `/clients/${clientId}` } : OWN_COSTS,
  project: ({ clientId, clientName, color, projectId, projectName }) =>
    clientId
      ? {
          key: projectId ?? `own ${clientId}`,
          name: projectName ?? "No project",
          detail: clientName,
          color,
          href: projectId ? `/projects/${projectId}` : null,
        }
      : OWN_COSTS,
  month: ({ date }) => {
    const month = date.slice(0, 7);
    return { key: month, name: monthName(month, true), detail: "", color: null, href: `/time/month?month=${month}` };
  },
};

const NONE = {
  ...{ minutes: 0, billableMinutes: 0, earnedCents: 0, backCents: 0 },
  ...{ billedCents: 0, paidCents: 0, spentCents: 0 },
};
const FIGURES = Object.keys(NONE) as (keyof typeof NONE)[];

function earnedRows(pieces: Earning[], by: Grouping): EarnedRow[] {
  const rows = new Map<string, EarnedRow>();
  for (const piece of pieces) {
    const about = ABOUT[by](piece);
    const row = rows.get(about.key) ?? { ...about, ...NONE };
    for (const figure of FIGURES) row[figure] += piece[figure];
    rows.set(about.key, row);
  }
  return [...rows.values()].sort(
    by === "month"
      ? (a, b) => a.key.localeCompare(b.key)
      : (a, b) => b.earnedCents - a.earnedCents || b.minutes - a.minutes || a.name.localeCompare(b.name),
  );
}

const perHour = (cents: number, minutes: number): number | null =>
  minutes ? Math.round((cents * 60) / minutes) : null;

/** What an hour came to. What a client pays back is no pay for hours. Null with no hours to share it over. */
export const hourOf = ({ earnedCents, backCents, minutes }: Pick<EarnedRow, "earnedCents" | "backCents" | "minutes">) =>
  perHour(earnedCents - backCents, minutes);

const HOW_EARNED =
  "Hours are earned the day you worked them. A fixed price, or a line you wrote on an invoice yourself, is earned the day its invoice is dated. What a client pays back is earned the day you spent it, and isn't part of what an hour came to. A credit comes off on its own day. Everything is before tax and after discounts.";

const BILLED_BEFORE =
  "Hours you had billed before you brought them in count as billed on the day you worked them. What was paid for them isn't counted.";

export type EarnedReport = {
  asked: EarnedAsked;
  title: string;
  rows: EarnedRow[];
  earned: Earned[];
  sheet: Sheet;
  fixed: Sheet;
  /** Null when nothing was spent. */
  left: Left | null;
};

export async function earnedReport(tx: Tx, me: Me, asked: EarnedAsked): Promise<EarnedReport> {
  const pieces = await earnings(tx, me, asked);
  const all = earnedRows(pieces, asked.by);
  const rows = all.filter((row) => row.minutes || row.earnedCents || row.billedCents || row.paidCents);
  const about = [
    HOW_EARNED,
    ...((await hasBilledBefore(tx, asked)) ? [BILLED_BEFORE] : []),
    ...((await hasOtherCurrency(tx, me, asked)) ? [leftOut(me.currency)] : []),
  ];
  return {
    asked,
    title: headline(rows, asked, me.currency),
    rows,
    earned: pieces.flatMap(({ earnedCents, clientId, ...piece }) =>
      clientId && earnedCents ? [{ ...piece, clientId, cents: earnedCents }] : [],
    ),
    sheet: earnedSheet(rows, asked, me.currency, about),
    fixed: await fixedPrices(tx, me, asked, pieces),
    left: leftAfterExpenses(all, asked, me.currency),
  };
}

function headline(rows: EarnedRow[], span: Span, currency: string): string {
  const when = saySpan(span);
  const minutes = rows.reduce((sum, row) => sum + row.minutes, 0);
  const cents = rows.reduce((sum, row) => sum + row.earnedCents, 0);
  if (!minutes && !cents) return `Nothing earned ${when}.`;
  if (!cents) return `${formatMinutes(minutes)} logged ${when}, and none of it earned money.`;
  if (cents < 0) return `${formatMoney(-cents, currency)} more was credited than earned ${when}.`;
  const hour = hourOf({ minutes, earnedCents: cents, backCents: rows.reduce((sum, row) => sum + row.backCents, 0) });
  const each = !hour ? "" : `, ${formatMoney(Math.round(hour / 100) * 100, currency)} for every hour worked`;
  return `${formatMoney(cents, currency)} earned ${when}${each}.`;
}

function earnedSheet(rows: EarnedRow[], { by, ...span }: EarnedAsked, currency: string, about: string[]): Sheet {
  const ofProject = by === "project";
  return {
    title: `Earned by ${by}, ${spanOnPaper(span)}`,
    about,
    file: `Earned by ${by} ${span.from} to ${span.to}`,
    days: [span.from, span.to],
    currency,
    groups: [],
    columns: [
      { name: NAMED[by], kind: "text" },
      ...(ofProject ? [{ name: "Client", kind: "text" as const }] : []),
      { name: "Hours", kind: "hours" },
      { name: "Billable hours", kind: "hours" },
      ...["Earned", "Billed", "Paid", "Earned an hour"].map((name) => ({ name, kind: "money" as const })),
    ],
    sections: [
      {
        group: [],
        rows: rows.map((row) => ({
          key: row.key,
          cells: [
            row.name,
            ...(ofProject ? [row.detail] : []),
            row.minutes,
            row.billableMinutes,
            row.earnedCents,
            row.billedCents,
            row.paidCents,
            hourOf(row),
          ],
        })),
      },
    ],
  };
}

/** What each fixed price comes to for an hour, over all the time ever put into it. */
async function fixedPrices(tx: Tx, me: Me, span: Span, pieces: Earning[]): Promise<Sheet> {
  const touched = new Set(pieces.map((piece) => piece.projectId));
  const found = await tx
    .select({
      id: projects.id,
      name: projects.name,
      client: clients.name,
      color: clients.color,
      cents: sql<number>`${projects.fixedCents}`,
      minutes: sql<number>`coalesce(sum(${timeEntries.minutes}), 0)`,
      usual: usualRate,
    })
    .from(projects)
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(timeEntries, and(eq(timeEntries.projectId, projects.id), isNotNull(timeEntries.minutes)))
    .where(isNotNull(projects.fixedCents))
    .groupBy(projects.id)
    .orderBy(clients.name, projects.name);
  const rows = found
    .filter(({ id }) => touched.has(id))
    .map(({ id, name, client, color, cents, minutes, usual }): Row => ({
      key: id,
      color,
      href: `/projects/${id}`,
      cells: [name, client, cents, minutes, perHour(cents, minutes), usual || null],
    }));
  return {
    title: "What fixed prices came to for an hour",
    about: ["Hours are all the time you have ever put in, so what an hour comes to falls until the work is done."],
    file: `Fixed prices ${span.from} to ${span.to}`,
    days: [span.from, span.to],
    currency: me.currency,
    groups: [],
    columns: [
      { name: "Project", kind: "text" },
      { name: "Client", kind: "text" },
      { name: "Price", kind: "money" },
      { name: "Hours so far", kind: "hours" },
      { name: "Comes to, an hour", kind: "money" },
      { name: "Your rate, an hour", kind: "money" },
    ],
    sections: [{ group: [], rows }],
  };
}
