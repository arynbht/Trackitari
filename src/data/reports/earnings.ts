import { and, between, eq, isNotNull, sql } from "drizzle-orm";
import type { Period } from "@/domain/period";
import { shareOut } from "@/domain/shares";
import type { Tx } from "../db";
import type { Me } from "../me";
import { clients, projects, timeEntries } from "../schema";
import { entryCents, isBilled } from "../unbilled";
import { expensesIn } from "./expenses-in";
import { invoicesAround, sumOf, type Kept } from "./invoices-around";
import type { NumberedLine, Work } from "./numbered-lines";

/** The smallest piece every report is added up from: one thing that happened on one day. Money is before tax. */
export type Earning = Omit<Work, "clientId"> & {
  /** Null for a cost of the person's own. */
  clientId: string | null;
  date: string;
  minutes: number;
  /** Hours behind a fixed price are paid for too, so they count. */
  billableMinutes: number;
  earnedCents: number;
  /** The part of `earnedCents` that is for expenses the client pays back, so it isn't pay for hours. */
  backCents: number;
  billedCents: number;
  /** What came in, less what was given back. */
  paidCents: number;
  /** What was spent, whether or not a client pays it back. */
  spentCents: number;
};

const NOTHING = {
  minutes: 0,
  billableMinutes: 0,
  earnedCents: 0,
  backCents: 0,
  billedCents: 0,
  paidCents: 0,
  spentCents: 0,
};

/**
 * Every sum about earnings comes from here, so no two reports disagree. Money that comes or goes some
 * other way is one more list of pieces in this one.
 */
export async function earnings(tx: Tx, me: Me, period: Period): Promise<Earning[]> {
  const lines = await invoicesAround(tx, me, period);
  const inPeriod = ({ date }: Earning) => date >= period.from && date <= period.to;
  return [
    ...(await hoursLogged(tx, period, lines)),
    ...(await moneySpent(tx, period)),
    ...[
      ...lines.flatMap(earnedOnPaper),
      ...lines.flatMap(billed),
      ...lines.flatMap(credited),
      ...lines.flatMap(paidFor),
    ].filter(inPeriod),
  ];
}

// Invoices ------------------------------------------------------------------------------

const workOf = ({ clientId, clientName, color, projectId, projectName }: Work): Work => ({
  clientId,
  clientName,
  color,
  projectId,
  projectName,
});

const earned = ({ expenseId }: NumberedLine, cents: number) => ({
  earnedCents: cents,
  backCents: expenseId === null ? 0 : cents,
});

/**
 * A price or a line the person wrote is earned the day its invoice is dated. Hours that aren't in the
 * log are earned when they were worked, and what a client pays back is earned when it was spent.
 */
const earnedOnPaper = ({ lines }: Kept): Earning[] =>
  lines
    .filter((line) => line.timeEntryId === null)
    .map((line) => {
      const minutes = line.minutes ?? 0;
      const date = (minutes || line.expenseId ? line.workDate : null) ?? line.issueDate;
      return {
        ...NOTHING,
        ...workOf(line),
        date,
        minutes,
        billableMinutes: minutes,
        ...earned(line, line.keptCents),
      };
    });

const billed = ({ lines }: Kept): Earning[] =>
  lines.map((line) => ({ ...NOTHING, ...workOf(line), date: line.issueDate, billedCents: line.keptCents }));

// Credits, and money that came and went ----------------------------------------------------

/** What has been credited of each line by then. Shares of all of it, so a whole invoice comes to nothing. */
const creditedBy = ({ lines, credits }: Kept, upTo: number): number[] =>
  shareOut(
    sumOf(credits.slice(0, upTo).map(({ netCents }) => netCents)),
    lines.map((line) => line.keptCents),
  );

/** A credit takes away from what was billed and what was earned, on its own day and from every line alike. */
const credited = (kept: Kept): Earning[] =>
  kept.credits.flatMap(({ date }, i) => {
    const [before, now] = [creditedBy(kept, i), creditedBy(kept, i + 1)];
    return kept.lines.map((line, at) => {
      const cents = (before[at] ?? 0) - (now[at] ?? 0);
      return { ...NOTHING, ...workOf(line), date, billedCents: cents, ...earned(line, cents) };
    });
  });

/**
 * Each payment pays for every line and the tax alike, by what was left of them after the credits so far.
 * The shares are of all that has arrived by then, so they come to exactly what was billed once the last
 * of it has.
 */
function paidFor(kept: Kept): Earning[] {
  const { lines, taxCents, credits, paid } = kept;
  const whole = [...lines.map((line) => line.keptCents), taxCents];
  const weightsOn = (day: string) => {
    const so = credits.filter(({ date }) => date <= day);
    const off = creditedBy(kept, so.length);
    const left = [
      ...lines.map((line, i) => line.keptCents - (off[i] ?? 0)),
      taxCents - sumOf(so.map((credit) => credit.taxCents)),
    ];
    return sumOf(left) > 0 ? left : whole;
  };
  let arrived = 0;
  let before = whole.map(() => 0);
  return paid.flatMap(({ date, cents }) => {
    arrived += cents;
    const now = shareOut(arrived, weightsOn(date));
    const pieces = lines.map((line, i) => ({
      ...NOTHING,
      ...workOf(line),
      date,
      paidCents: (now[i] ?? 0) - (before[i] ?? 0),
    }));
    before = now;
    return pieces;
  });
}

// Expenses -------------------------------------------------------------------------------

/** What was spent, and what the client still has to be billed for it. Once billed, it is a line of an invoice. */
const moneySpent = async (tx: Tx, { from, to }: Period): Promise<Earning[]> =>
  (await expensesIn(tx, { from, to })).map(({ date, costCents, chargeCents, open, client, project }) => ({
    ...NOTHING,
    clientId: client?.id ?? null,
    clientName: client?.name ?? "Your own costs",
    color: client?.color ?? "",
    projectId: project?.id ?? null,
    projectName: project?.name ?? null,
    date,
    spentCents: costCents,
    earnedCents: open ? chargeCents : 0,
    backCents: open ? chargeCents : 0,
  }));

// Hours in the log -----------------------------------------------------------------------

/**
 * Hours are worth their rate. Once they are on an invoice they are worth what it kept of them. Hours billed
 * before they were brought in are on no invoice here, so they count as billed the day they were worked.
 */
async function hoursLogged(tx: Tx, { from, to }: Period, kept: Kept[]): Promise<Earning[]> {
  const onInvoice = new Map(kept.flatMap(({ lines }) => lines.map((line) => [line.timeEntryId, line.keptCents])));
  const rows = await tx
    .select({
      id: timeEntries.id,
      date: timeEntries.workDate,
      minutes: sql<number>`${timeEntries.minutes}`,
      billable: timeEntries.billable,
      fixed: sql<boolean>`${projects.fixedCents} is not null`.mapWith(Boolean),
      billed: isBilled,
      billedBefore: timeEntries.billedElsewhere,
      cents: entryCents,
      clientId: clients.id,
      clientName: clients.name,
      color: clients.color,
      projectId: projects.id,
      projectName: projects.name,
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .where(and(isNotNull(timeEntries.minutes), between(timeEntries.workDate, from, to)));
  return rows.map(({ id, date, minutes, billable, fixed, billed, billedBefore, cents, ...work }) => {
    const before = billedBefore && billable && !fixed ? cents : 0;
    const open = billable && !fixed && !billed ? cents : 0;
    return {
      ...NOTHING,
      ...work,
      date,
      minutes,
      billableMinutes: billable || fixed ? minutes : 0,
      earnedCents: onInvoice.get(id) ?? open + before,
      billedCents: before,
    };
  });
}

/** Whether billable hours billed before they were brought in are among these days, so a report can say how they count. */
export async function hasBilledBefore(tx: Tx, { from, to }: Period): Promise<boolean> {
  const [one] = await tx
    .select({ id: timeEntries.id })
    .from(timeEntries)
    .where(
      and(
        eq(timeEntries.billedElsewhere, true),
        eq(timeEntries.billable, true),
        between(timeEntries.workDate, from, to),
      ),
    )
    .limit(1);
  return one !== undefined;
}
