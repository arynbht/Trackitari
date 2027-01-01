import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { creditParts, type Left } from "@/domain/credit";
import { formatMoney } from "@/domain/money";
import type { PaidBy } from "@/domain/paid-by";
import { localDate } from "@/domain/time";
import type { Tx } from "./db";
import { depositsTakenOff } from "./deposits";
import type { InvoiceSheet } from "./invoice-sheet";
import type { Me } from "./me";
import { Refusal } from "./refusal";
import { business, clients, credits, givenBack, invoices, invoiceTotals } from "./schema";

const totalCents = sql<number>`${credits.netCents} + ${credits.taxCents}`;
const invoiceNumber = sql<string>`${invoices.printedNumber}`;

export type CreditRow = {
  id: string;
  printedNumber: string;
  client: { id: string; name: string };
  /** The number of the invoice it takes money off. */
  creditFor: string;
  totalCents: number;
  currency: string;
  canceled: boolean;
};

/** The newest first. */
export async function listCredits(tx: Tx): Promise<CreditRow[]> {
  const rows = await tx
    .select({
      id: credits.id,
      printedNumber: sql<string>`${credits.printedNumber}`,
      client: { id: clients.id, name: clients.name },
      creditFor: invoiceNumber,
      totalCents,
      currency: invoices.currency,
      voidedAt: credits.voidedAt,
    })
    .from(credits)
    .innerJoin(invoices, eq(invoices.id, credits.invoiceId))
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .orderBy(desc(credits.number));
  return rows.map(({ voidedAt, ...row }) => ({ ...row, canceled: voidedAt !== null }));
}

/** What an invoice was for, less the credits that stand. */
async function leftToCredit(tx: Tx, { id, discountCents }: typeof invoices.$inferSelect): Promise<Left> {
  const [totals] = await tx.select().from(invoiceTotals).where(eq(invoiceTotals.invoiceId, id));
  const [credited] = await tx
    .select({ netCents: sql<number>`coalesce(sum(${credits.netCents}), 0)` })
    .from(credits)
    .where(and(eq(credits.invoiceId, id), isNull(credits.voidedAt)));
  if (!totals || !credited) throw new Error("The invoice has no totals");
  return {
    netCents: totals.subtotalCents - discountCents - credited.netCents,
    totalCents: totals.totalCents - totals.creditedCents,
  };
}

/** Before tax, or null for everything that is left. The client reads the reason on the credit. */
export type CreditInput = { netCents: number | null; reason: string };

/**
 * Takes money off an invoice that has its number, with a credit that gets the next one. It is final at once,
 * so there is never a half-made one. A paid invoice can be credited too: then the client is owed money back.
 */
export async function creditInvoice(
  tx: Tx,
  me: Me,
  invoiceId: string,
  { netCents, reason }: CreditInput,
  now: Date,
): Promise<string> {
  const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId));
  if (!invoice) throw new Refusal("That invoice isn't there.");
  if (!invoice.issuedAt) throw new Refusal("This is still a draft, so change it instead.");
  if (invoice.voidedAt) throw new Refusal("This invoice is canceled, so there is nothing to take off it.");
  const left = await leftToCredit(tx, invoice);
  if (left.totalCents <= 0) throw new Refusal("All of this invoice has been credited already.");
  if (netCents !== null && netCents > left.netCents) {
    const beforeTax = invoice.taxBasisPoints ? " before tax" : "";
    throw new Refusal(`Only ${formatMoney(left.netCents, invoice.currency)}${beforeTax} is left to credit.`);
  }
  await refuseDepositTakenOff(tx, invoiceId, left.netCents - (netCents ?? left.netCents));
  const parts = creditParts(left, invoice.taxBasisPoints, netCents ?? left.netCents);
  const [next] = await tx.select({ number: business.nextInvoice }).from(business);
  if (!next) throw new Error("The data file has no business row");
  const [credit] = await tx
    .insert(credits)
    .values({
      invoiceId,
      number: next.number,
      issueDate: localDate(now, me.timezone),
      netCents: parts.netCents,
      taxCents: parts.taxCents,
      reason,
      createdAt: now,
    })
    .returning({ id: credits.id });
  if (!credit) throw new Error("The credit was not saved");
  await tx.update(business).set({ nextInvoice: next.number + 1 });
  return credit.id;
}

/** A deposit that another invoice takes off can't be credited too, or the client gets it back twice. */
async function refuseDepositTakenOff(tx: Tx, invoiceId: string, staysCents: number) {
  const deposits = await depositsTakenOff(tx, invoiceId);
  if (deposits.reduce((sum, { cents }) => sum + cents, 0) <= staysCents) return;
  const by = deposits.find((deposit) => deposit.by !== null)?.by;
  throw new Refusal(
    by
      ? `The deposit on this invoice is taken off invoice ${by}. Credit that one instead.`
      : "Your draft takes off the deposit on this invoice. Take that line off the draft first.",
  );
}

/** What it took off goes back on its invoice. Its number stays used. */
export async function cancelCredit(tx: Tx, id: string, now: Date): Promise<void> {
  await changeCredit(tx, id, { voidedAt: now });
}

export async function noteCreditEmailed(tx: Tx, id: string, now: Date): Promise<void> {
  await changeCredit(tx, id, { emailedAt: now });
}

async function changeCredit(tx: Tx, id: string, change: { voidedAt: Date } | { emailedAt: Date }) {
  const changed = await tx.update(credits).set(change).where(eq(credits.id, id)).returning({ id: credits.id });
  if (!changed.length) throw new Refusal("That credit isn't there.");
}

/** A credit as it is on paper. It is from and to whoever its invoice was, whatever changed since. */
export type CreditSheet = InvoiceSheet & Required<Pick<InvoiceSheet, "creditFor">>;

export async function creditSheetOf(tx: Tx, id: string): Promise<CreditSheet | null> {
  const [row] = await tx
    .select({ credit: credits, invoice: invoices })
    .from(credits)
    .innerJoin(invoices, eq(invoices.id, credits.invoiceId))
    .where(eq(credits.id, id));
  if (!row) return null;
  const { credit, invoice } = row;
  if (credit.printedNumber === null || invoice.printedNumber === null) throw new Error("A credit has no number");
  const line = { id, workDate: null, description: credit.reason, minutes: null, rateCents: null };
  return {
    id,
    clientId: invoice.clientId,
    state: credit.voidedAt ? "canceled" : "credited",
    number: credit.number,
    printedNumber: credit.printedNumber,
    creditFor: { id: invoice.id, printedNumber: invoice.printedNumber },
    issueDate: credit.issueDate,
    dueDate: credit.issueDate,
    termsDays: 0,
    currency: invoice.currency,
    from: { name: invoice.fromName, address: invoice.fromAddress },
    to: { name: invoice.toName, address: invoice.toAddress },
    groups: [{ heading: "", amountCents: credit.netCents, lines: [{ ...line, amountCents: credit.netCents }] }],
    subtotalCents: credit.netCents,
    discountCents: 0,
    taxBasisPoints: invoice.taxBasisPoints,
    taxCents: credit.taxCents,
    totalCents: credit.netCents + credit.taxCents,
    credits: [],
    payments: [],
    balanceCents: 0,
    note: "",
    payTo: [],
    payNote: "",
    emailedAt: credit.emailedAt,
  };
}

/** Money the person sent back from their own account. The app only remembers it. */
export async function giveBack(
  tx: Tx,
  me: Me,
  invoiceId: string,
  given: { amountCents: number; givenOn: string; method: PaidBy; note: string },
  now: Date,
): Promise<void> {
  if (given.givenOn > localDate(now, me.timezone)) throw new Refusal("Choose today or an earlier day.");
  await tx.insert(givenBack).values({ invoiceId, ...given, createdAt: now });
}

export async function removeGivenBack(tx: Tx, invoiceId: string, id: string): Promise<void> {
  const removed = await tx
    .delete(givenBack)
    .where(and(eq(givenBack.id, id), eq(givenBack.invoiceId, invoiceId)))
    .returning({ id: givenBack.id });
  if (!removed.length) throw new Refusal("That isn't there.");
}
