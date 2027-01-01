import { and, asc, between, eq, exists, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import type { Period } from "@/domain/period";
import { shareOut } from "@/domain/shares";
import type { Tx } from "../db";
import type { Me } from "../me";
import { clients, invoiceLines, invoices, invoiceTotals, payments, projects, timeEntries } from "../schema";
import { entryCents, isBilled } from "../unbilled";

/** What work was for. A line the person wrote on an invoice has a client and no project. */
export type Work = {
  clientId: string;
  clientName: string;
  color: string;
  projectId: string | null;
  projectName: string | null;
};

/** The smallest piece every report is added up from: one thing that happened on one day. Money is before tax. */
export type Earning = Work & {
  date: string;
  minutes: number;
  /** Hours behind a fixed price are paid for too, so they count. */
  billableMinutes: number;
  earnedCents: number;
  billedCents: number;
  paidCents: number;
};

const NOTHING = { minutes: 0, billableMinutes: 0, earnedCents: 0, billedCents: 0, paidCents: 0 };

/**
 * Every sum about earnings comes from here, so no two reports disagree. Money that comes or goes some
 * other way, such as an expense or a credit, is one more list of pieces in this one.
 */
export async function earnings(tx: Tx, me: Me, period: Period): Promise<Earning[]> {
  const lines = keptLines(await linesAround(tx, me, period), await taxOf(tx, me));
  const inPeriod = ({ date }: Earning) => date >= period.from && date <= period.to;
  return [
    ...(await hoursLogged(tx, period, lines)),
    ...[...lines.flatMap(earnedOnPaper), ...lines.flatMap(billed), ...paidFor(lines, await paidOn(tx, lines))].filter(
      inPeriod,
    ),
  ];
}

/** Whether something in these days was billed in another currency, which the sums leave out. */
export async function hasOtherCurrency(tx: Tx, me: Me, { from, to }: Period): Promise<boolean> {
  const [other] = await tx
    .select({ id: invoices.id })
    .from(invoices)
    .leftJoin(payments, eq(payments.invoiceId, invoices.id))
    .where(
      and(
        isNotNull(invoices.issuedAt),
        isNull(invoices.voidedAt),
        sql`${invoices.currency} <> ${me.currency}`,
        or(between(invoices.issueDate, from, to), between(payments.receivedOn, from, to)),
      ),
    )
    .limit(1);
  return other !== undefined;
}

export const leftOut = (currency: string): string => `Invoices that aren't in ${currency} are left out.`;

// The lines of numbered invoices ---------------------------------------------------------

export type NumberedLine = Work & {
  id: string;
  invoiceId: string;
  issueDate: string;
  workDate: string | null;
  timeEntryId: string | null;
  priceOf: string | null;
  description: string;
  minutes: number | null;
  rateCents: number | null;
  amountCents: number;
  discountCents: number;
};

/** The project a line bills. Its heading is the project as it was called, for a line that names no more. */
const projectOfLine = sql`coalesce(${timeEntries.projectId}, ${invoiceLines.priceOf}, (
  select p.id from projects p where p.client_id = ${invoices.clientId} and p.name = ${invoiceLines.heading}))`;

/** The lines of invoices that count, in the currency the person uses. */
export async function numberedLines(tx: Tx, me: Me, which: SQL | undefined): Promise<NumberedLine[]> {
  const rows = await tx
    .select({
      id: invoiceLines.id,
      invoiceId: invoices.id,
      issueDate: sql<string>`${invoices.issueDate}`,
      workDate: invoiceLines.workDate,
      timeEntryId: invoiceLines.timeEntryId,
      priceOf: invoiceLines.priceOf,
      description: invoiceLines.description,
      minutes: invoiceLines.minutes,
      rateCents: invoiceLines.rateCents,
      amountCents: invoiceLines.amountCents,
      discountCents: invoices.discountCents,
      clientId: clients.id,
      clientName: clients.name,
      color: clients.color,
      projectId: sql<string | null>`${projects.id}`,
      projectName: sql<string | null>`${projects.name}`,
    })
    .from(invoiceLines)
    .innerJoin(invoices, eq(invoices.id, invoiceLines.invoiceId))
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .leftJoin(timeEntries, eq(timeEntries.id, invoiceLines.timeEntryId))
    .leftJoin(projects, sql`${projects.id} = ${projectOfLine}`)
    .where(and(isNotNull(invoices.issuedAt), isNull(invoices.voidedAt), eq(invoices.currency, me.currency), which))
    .orderBy(asc(invoices.issueDate), asc(invoices.number), asc(invoiceLines.position));
  return rows;
}

/** Whole invoices with anything to do with these days: dated in them, paid in them, or for work done in them. */
function linesAround(tx: Tx, me: Me, { from, to }: Period): Promise<NumberedLine[]> {
  const paidThen = tx
    .select({ id: payments.id })
    .from(payments)
    .where(and(eq(payments.invoiceId, invoices.id), between(payments.receivedOn, from, to)));
  const workedThen = sql`${invoices.id} in (select l.invoice_id from invoice_lines l where l.work_date between ${from} and ${to})`;
  return numberedLines(tx, me, or(between(invoices.issueDate, from, to), exists(paidThen), workedThen));
}

async function taxOf(tx: Tx, me: Me): Promise<Map<string, number>> {
  const rows = await tx
    .select({ id: invoices.id, taxCents: invoiceTotals.taxCents })
    .from(invoiceTotals)
    .innerJoin(invoices, eq(invoices.id, invoiceTotals.invoiceId))
    .where(and(isNotNull(invoices.issuedAt), eq(invoices.currency, me.currency)));
  return new Map(rows.map((row) => [row.id, row.taxCents]));
}

/** One invoice, with what each line comes to once the discount has come off all of them alike. */
type Kept = { id: string; taxCents: number; lines: (NumberedLine & { keptCents: number })[] };

function keptLines(lines: NumberedLine[], tax: Map<string, number>): Kept[] {
  return [...Map.groupBy(lines, (line) => line.invoiceId)].map(([id, mine]) => {
    const amounts = mine.map((line) => line.amountCents);
    const whole = amounts.reduce((sum, cents) => sum + cents, 0) - (mine[0]?.discountCents ?? 0);
    const kept = shareOut(whole, amounts);
    return { id, taxCents: tax.get(id) ?? 0, lines: mine.map((line, i) => ({ ...line, keptCents: kept[i] ?? 0 })) };
  });
}

const workOf = ({ clientId, clientName, color, projectId, projectName }: Work): Work => ({
  clientId,
  clientName,
  color,
  projectId,
  projectName,
});

/** A price or a line the person wrote is earned the day its invoice is dated. Hours that aren't in the log are earned when they were worked. */
const earnedOnPaper = ({ lines }: Kept): Earning[] =>
  lines
    .filter((line) => line.timeEntryId === null)
    .map((line) => {
      const minutes = line.minutes ?? 0;
      const date = (minutes ? line.workDate : null) ?? line.issueDate;
      return { ...NOTHING, ...workOf(line), date, minutes, billableMinutes: minutes, earnedCents: line.keptCents };
    });

const billed = ({ lines }: Kept): Earning[] =>
  lines.map((line) => ({ ...NOTHING, ...workOf(line), date: line.issueDate, billedCents: line.keptCents }));

// Money that arrived ---------------------------------------------------------------------

type Paid = { invoiceId: string; date: string; cents: number };

async function paidOn(tx: Tx, invoicesKept: Kept[]): Promise<Map<string, Paid[]>> {
  const rows = await tx
    .select({ invoiceId: payments.invoiceId, date: payments.receivedOn, cents: payments.amountCents })
    .from(payments)
    .orderBy(asc(payments.receivedOn), asc(payments.createdAt), asc(payments.id));
  const wanted = new Set(invoicesKept.map(({ id }) => id));
  return Map.groupBy(
    rows.filter(({ invoiceId }) => wanted.has(invoiceId)),
    ({ invoiceId }) => invoiceId,
  );
}

/**
 * Each payment pays for every line and the tax alike. The shares are of all that has arrived so far, so
 * they come to exactly what was billed once the last of it has.
 */
const paidFor = (kept: Kept[], paid: Map<string, Paid[]>): Earning[] =>
  kept.flatMap(({ id, lines, taxCents }) => {
    const weights = [...lines.map((line) => line.keptCents), taxCents];
    let arrived = 0;
    let before = weights.map(() => 0);
    return (paid.get(id) ?? []).flatMap(({ date, cents }) => {
      arrived += cents;
      const now = shareOut(arrived, weights);
      const pieces = lines.map((line, i) => ({
        ...NOTHING,
        ...workOf(line),
        date,
        paidCents: (now[i] ?? 0) - (before[i] ?? 0),
      }));
      before = now;
      return pieces;
    });
  });

// Hours in the log -----------------------------------------------------------------------

/** Hours are worth their rate. Once they are on an invoice they are worth what it kept of them. */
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
  return rows.map(({ id, date, minutes, billable, fixed, billed, cents, ...work }) => {
    const open = billable && !fixed && !billed ? cents : 0;
    return {
      ...NOTHING,
      ...work,
      date,
      minutes,
      billableMinutes: billable || fixed ? minutes : 0,
      earnedCents: onInvoice.get(id) ?? open,
    };
  });
}
