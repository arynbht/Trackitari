import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { payLines } from "@/domain/bank";
import { stateOf, type InvoiceState } from "@/domain/invoice-state";
import type { PaidBy } from "@/domain/paid-by";
import { printedNumber } from "@/domain/printed-number";
import { addDays, localDate } from "@/domain/time";
import { loadBank } from "./bank";
import type { Tx } from "./db";
import type { Me } from "./me";
import { clients, credits, givenBack, invoiceLines, invoices, invoiceTotals, payments } from "./schema";
import { loadSettings } from "./settings";

export type SheetLine = {
  id: string;
  workDate: string | null;
  description: string;
  minutes: number | null;
  rateCents: number | null;
  amountCents: number;
};

/** A project's lines. The person's own have an empty heading. */
export type SheetGroup = { heading: string; amountCents: number; lines: SheetLine[] };

/** Money that came, or that went back when the amount is below zero. */
export type SheetPayment = { id: string; amountCents: number; receivedOn: string; method: PaidBy; note: string };

/** A credit that stands. A canceled one takes nothing off. */
export type SheetCredit = { id: string; printedNumber: string; totalCents: number };

/** Everything on the paper. A draft shows the number and dates it would get if it were sent now. */
export type InvoiceSheet = {
  id: string;
  clientId: string;
  state: InvoiceState;
  number: number;
  /** The number as it is on paper, such as "INV-0042". */
  printedNumber: string;
  /** The invoice this takes money off, when it is a credit. */
  creditFor?: { id: string; printedNumber: string };
  issueDate: string;
  dueDate: string;
  termsDays: number;
  currency: string;
  from: { name: string; address: string };
  to: { name: string; address: string };
  groups: SheetGroup[];
  subtotalCents: number;
  discountCents: number;
  taxBasisPoints: number;
  taxCents: number;
  totalCents: number;
  credits: SheetCredit[];
  payments: SheetPayment[];
  /** Below zero when the client has paid more than they owe. */
  balanceCents: number;
  note: string;
  payTo: [name: string, value: string][];
  payNote: string;
  emailedAt: Date | null;
};

type Invoice = typeof invoices.$inferSelect;

export async function sheetOf(tx: Tx, me: Me, id: string, now: Date): Promise<InvoiceSheet | null> {
  const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, id));
  if (!invoice) return null;
  const [totals] = await tx.select().from(invoiceTotals).where(eq(invoiceTotals.invoiceId, id));
  if (!totals) throw new Error("The invoice has no totals");
  const copy = invoice.issuedAt ? keptCopy(invoice) : await copyAsOfNow(tx, me, invoice, now);
  return {
    id,
    clientId: invoice.clientId,
    state: stateOf({ ...invoice, ...totals }, localDate(now, me.timezone)),
    number: copy.number,
    printedNumber: copy.printedNumber,
    issueDate: copy.issueDate,
    dueDate: copy.dueDate,
    termsDays: invoice.termsDays,
    currency: invoice.currency,
    from: { name: copy.fromName, address: copy.fromAddress },
    to: { name: copy.toName, address: copy.toAddress },
    groups: await groupsOf(tx, id),
    subtotalCents: totals.subtotalCents,
    discountCents: invoice.discountCents,
    taxBasisPoints: invoice.taxBasisPoints,
    taxCents: totals.taxCents,
    totalCents: totals.totalCents,
    credits: await creditsOn(tx, id),
    payments: await paymentsOf(tx, id),
    balanceCents: totals.balanceCents,
    note: invoice.note,
    payTo: copy.payTo,
    payNote: copy.payNote,
    emailedAt: invoice.emailedAt,
  };
}

/** What an invoice would copy onto itself if it got its number now. */
export async function copyAsOfNow(tx: Tx, me: Me, invoice: Invoice, now: Date) {
  const business = await loadSettings(tx);
  const [client] = await tx.select().from(clients).where(eq(clients.id, invoice.clientId));
  if (!client) throw new Error("The invoice has no client");
  const bank = await loadBank(tx);
  const issueDate = localDate(now, me.timezone);
  const style = { prefix: business.invoicePrefix, digits: business.invoiceDigits };
  return {
    number: business.nextInvoice,
    printedNumber: printedNumber(business.nextInvoice, style),
    issueDate,
    dueDate: addDays(issueDate, invoice.termsDays),
    fromName: business.name.trim() || business.person.trim(),
    fromAddress: business.address,
    toName: client.name,
    toAddress: client.address,
    payTo: payLines(bank),
    payNote: bank.extra,
  };
}

function keptCopy(invoice: Invoice) {
  const { number, printedNumber, issueDate, dueDate } = invoice;
  if (number === null || printedNumber === null || issueDate === null || dueDate === null) {
    throw new Error("A numbered invoice is missing its number or a date");
  }
  const { fromName, fromAddress, toName, toAddress, payTo, payNote } = invoice;
  return { number, printedNumber, issueDate, dueDate, fromName, fromAddress, toName, toAddress, payTo, payNote };
}

async function groupsOf(tx: Tx, invoiceId: string): Promise<SheetGroup[]> {
  const rows = await tx
    .select({
      heading: invoiceLines.heading,
      id: invoiceLines.id,
      workDate: invoiceLines.workDate,
      description: invoiceLines.description,
      minutes: invoiceLines.minutes,
      rateCents: invoiceLines.rateCents,
      amountCents: invoiceLines.amountCents,
    })
    .from(invoiceLines)
    .where(eq(invoiceLines.invoiceId, invoiceId))
    .orderBy(
      sql`${invoiceLines.heading} = ''`,
      // What was spent for the client, and for none of their projects, comes after the projects.
      sql`${invoiceLines.heading} = 'Expenses'`,
      asc(invoiceLines.heading),
      asc(invoiceLines.workDate),
      asc(invoiceLines.position),
    );
  const groups: SheetGroup[] = [];
  for (const { heading, ...line } of rows) {
    let group = groups.at(-1);
    if (group?.heading !== heading) {
      group = { heading, amountCents: 0, lines: [] };
      groups.push(group);
    }
    group.amountCents += line.amountCents;
    group.lines.push(line);
  }
  return groups;
}

/** What came and what went back, in the order of the days. */
async function paymentsOf(tx: Tx, invoiceId: string): Promise<SheetPayment[]> {
  const came = await tx
    .select({
      id: payments.id,
      amountCents: payments.amountCents,
      receivedOn: payments.receivedOn,
      method: payments.method,
      note: payments.note,
    })
    .from(payments)
    .where(eq(payments.invoiceId, invoiceId))
    .orderBy(asc(payments.receivedOn), asc(payments.createdAt));
  const went = await tx
    .select({
      id: givenBack.id,
      amountCents: sql<number>`-${givenBack.amountCents}`,
      receivedOn: givenBack.givenOn,
      method: givenBack.method,
      note: givenBack.note,
    })
    .from(givenBack)
    .where(eq(givenBack.invoiceId, invoiceId))
    .orderBy(asc(givenBack.givenOn), asc(givenBack.createdAt));
  return [...came, ...went].sort((a, b) => (a.receivedOn < b.receivedOn ? -1 : a.receivedOn > b.receivedOn ? 1 : 0));
}

function creditsOn(tx: Tx, invoiceId: string): Promise<SheetCredit[]> {
  return tx
    .select({
      id: credits.id,
      printedNumber: sql<string>`${credits.printedNumber}`,
      totalCents: sql<number>`${credits.netCents} + ${credits.taxCents}`,
    })
    .from(credits)
    .where(and(eq(credits.invoiceId, invoiceId), isNull(credits.voidedAt)))
    .orderBy(asc(credits.number));
}
