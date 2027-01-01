import { and, asc, between, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { Period } from "@/domain/period";
import { shareOut } from "@/domain/shares";
import type { Tx } from "../db";
import type { Me } from "../me";
import { credits, givenBack, invoices, invoiceTotals, payments } from "../schema";
import { numberedLines, type NumberedLine } from "./numbered-lines";

/** Whether something in these days was billed in another currency, which the sums leave out. */
export async function hasOtherCurrency(tx: Tx, me: Me, period: Period): Promise<boolean> {
  const [other] = await tx
    .select({ id: invoices.id })
    .from(invoices)
    .where(
      and(
        isNotNull(invoices.issuedAt),
        isNull(invoices.voidedAt),
        sql`${invoices.currency} <> ${me.currency}`,
        movedIn(period),
      ),
    )
    .limit(1);
  return other !== undefined;
}

/** Invoices that were dated, credited, paid or given back in these days. */
const movedIn = ({ from, to }: Period) =>
  or(
    between(invoices.issueDate, from, to),
    sql`${invoices.id} in (
      select invoice_id from payments where received_on between ${from} and ${to}
      union select invoice_id from credits where issue_date between ${from} and ${to}
      union select invoice_id from given_back where given_on between ${from} and ${to})`,
  );

export const leftOut = (currency: string): string => `Invoices that aren't in ${currency} are left out.`;

/** Whole invoices with anything to do with these days: the money, or the work and the expenses on them. */
export async function invoicesAround(tx: Tx, me: Me, period: Period): Promise<Kept[]> {
  return keptLines(await linesAround(tx, me, period), await taxOf(tx, me), await movesOf(tx));
}

function linesAround(tx: Tx, me: Me, period: Period): Promise<NumberedLine[]> {
  const { from, to } = period;
  const workedThen = sql`${invoices.id} in (select l.invoice_id from invoice_lines l where l.work_date between ${from} and ${to})`;
  return numberedLines(tx, me, or(movedIn(period), workedThen));
}

async function taxOf(tx: Tx, me: Me): Promise<Map<string, number>> {
  const rows = await tx
    .select({ id: invoices.id, taxCents: invoiceTotals.taxCents })
    .from(invoiceTotals)
    .innerJoin(invoices, eq(invoices.id, invoiceTotals.invoiceId))
    .where(and(isNotNull(invoices.issuedAt), eq(invoices.currency, me.currency)));
  return new Map(rows.map((row) => [row.id, row.taxCents]));
}

type Credit = { date: string; netCents: number; taxCents: number };
/** Money that came in, or went back when it is below zero. */
type Paid = { date: string; cents: number };
type Moves = { credits: Map<string, Credit[]>; paid: Map<string, Paid[]> };

/** What happened to each invoice after it was sent, in order. A credit that was canceled never was. */
async function movesOf(tx: Tx): Promise<Moves> {
  const allCredits = await tx
    .select({
      invoiceId: credits.invoiceId,
      date: credits.issueDate,
      netCents: credits.netCents,
      taxCents: credits.taxCents,
    })
    .from(credits)
    .where(isNull(credits.voidedAt))
    .orderBy(asc(credits.issueDate), asc(credits.number));
  const came = await tx
    .select({ invoiceId: payments.invoiceId, date: payments.receivedOn, cents: payments.amountCents })
    .from(payments);
  const went = await tx
    .select({ invoiceId: givenBack.invoiceId, date: givenBack.givenOn, cents: sql<number>`-${givenBack.amountCents}` })
    .from(givenBack);
  const paid = [...came, ...went].sort((a, b) => a.date.localeCompare(b.date) || b.cents - a.cents);
  return {
    credits: Map.groupBy(allCredits, ({ invoiceId }) => invoiceId),
    paid: Map.groupBy(paid, ({ invoiceId }) => invoiceId),
  };
}

/** One invoice, with what each line comes to once the discount has come off all of them alike. */
export type Kept = {
  taxCents: number;
  lines: (NumberedLine & { keptCents: number })[];
  credits: Credit[];
  paid: Paid[];
};

function keptLines(lines: NumberedLine[], tax: Map<string, number>, moves: Moves): Kept[] {
  return [...Map.groupBy(lines, (line) => line.invoiceId)].map(([id, mine]) => {
    const amounts = mine.map((line) => line.amountCents);
    const whole = sumOf(amounts) - (mine[0]?.discountCents ?? 0);
    const kept = shareOut(whole, amounts);
    return {
      taxCents: tax.get(id) ?? 0,
      lines: mine.map((line, i) => ({ ...line, keptCents: kept[i] ?? 0 })),
      credits: moves.credits.get(id) ?? [],
      paid: moves.paid.get(id) ?? [],
    };
  });
}

export const sumOf = (cents: number[]) => cents.reduce((sum, one) => sum + one, 0);
