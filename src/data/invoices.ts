import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { stateOf, type InvoiceState } from "@/domain/invoice-state";
import type { PaidBy } from "@/domain/paid-by";
import { localDate } from "@/domain/time";
import type { Tx } from "./db";
import { copyAsOfNow } from "./invoice-sheet";
import type { Me } from "./me";
import { Refusal } from "./refusal";
import { business, clients, invoices, invoiceTotals, payments } from "./schema";

export type InvoiceRow = {
  id: string;
  /** Null for a draft, as are the two dates. */
  number: number | null;
  /** The number as it is on paper. */
  printedNumber: string | null;
  client: { id: string; name: string; color: string };
  issueDate: string | null;
  dueDate: string | null;
  /** The day the last of the money arrived, once nothing is left. */
  paidOn: string | null;
  totalCents: number;
  paidCents: number;
  creditedCents: number;
  /** Below zero when the client has paid more than they owe. */
  balanceCents: number;
  currency: string;
  state: InvoiceState;
  emailed: boolean;
};

/** Drafts first, then the newest number first. */
export async function listInvoices(tx: Tx, today: string, clientId?: string): Promise<InvoiceRow[]> {
  const rows = await tx
    .select({
      id: invoices.id,
      number: invoices.number,
      printedNumber: invoices.printedNumber,
      clientId: clients.id,
      clientName: clients.name,
      color: clients.color,
      issueDate: invoices.issueDate,
      dueDate: invoices.dueDate,
      lastPaidOn: sql<
        string | null
      >`(select max(${payments.receivedOn}) from ${payments} where ${payments.invoiceId} = ${invoices.id})`,
      totalCents: invoiceTotals.totalCents,
      paidCents: invoiceTotals.paidCents,
      creditedCents: invoiceTotals.creditedCents,
      balanceCents: invoiceTotals.balanceCents,
      currency: invoices.currency,
      issuedAt: invoices.issuedAt,
      voidedAt: invoices.voidedAt,
      emailedAt: invoices.emailedAt,
    })
    .from(invoices)
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .innerJoin(invoiceTotals, eq(invoiceTotals.invoiceId, invoices.id))
    .where(clientId ? eq(invoices.clientId, clientId) : undefined)
    .orderBy(sql`${invoices.number} is not null`, desc(invoices.number), desc(invoices.createdAt));
  return rows.map(({ clientId, clientName, color, lastPaidOn, issuedAt, voidedAt, emailedAt, ...row }) => {
    const state = stateOf({ ...row, issuedAt, voidedAt }, today);
    return {
      ...row,
      client: { id: clientId, name: clientName, color },
      paidOn: state === "paid" ? lastPaidOn : null,
      state,
      emailed: emailedAt !== null,
    };
  });
}

/** Gives a draft its number and its own copy of what is printed. One that has them keeps them. */
export async function issueInvoice(tx: Tx, me: Me, id: string, now: Date): Promise<number> {
  const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, id));
  if (!invoice) throw new Refusal("That invoice isn't there.");
  if (invoice.number !== null) return invoice.number;
  const copy = await copyAsOfNow(tx, me, invoice, now);
  if (!copy.fromName) throw new Refusal("Say who the invoice is from in Settings first.");
  await tx
    .update(invoices)
    .set({ ...copy, issuedAt: now })
    .where(eq(invoices.id, id))
    .catch(withoutWhatWasCopied);
  await tx.update(business).set({ nextInvoice: copy.number + 1 });
  return copy.number;
}

export async function addPayment(
  tx: Tx,
  me: Me,
  id: string,
  payment: {
    amountCents: number;
    receivedOn: string;
    note: string;
    /** A bank transfer unless said. */ method?: PaidBy;
  },
  now: Date,
): Promise<void> {
  if (payment.receivedOn > localDate(now, me.timezone)) throw new Refusal("Choose today or an earlier day.");
  await tx.insert(payments).values({ invoiceId: id, ...payment, createdAt: now });
}

export async function removePayment(tx: Tx, invoiceId: string, paymentId: string): Promise<void> {
  const removed = await tx
    .delete(payments)
    .where(and(eq(payments.id, paymentId), eq(payments.invoiceId, invoiceId)))
    .returning({ id: payments.id });
  if (!removed.length) throw new Refusal("That payment isn't there.");
}

export async function cancelInvoice(tx: Tx, id: string, now: Date): Promise<void> {
  const canceled = await tx
    .update(invoices)
    .set({ voidedAt: now })
    .where(and(eq(invoices.id, id), isNotNull(invoices.issuedAt)))
    .returning({ id: invoices.id });
  if (!canceled.length) throw new Refusal("Only an invoice with its number can be canceled.");
}

export async function noteEmailed(tx: Tx, id: string, now: Date): Promise<void> {
  const noted = await tx
    .update(invoices)
    .set({ emailedAt: now })
    .where(eq(invoices.id, id))
    .returning({ id: invoices.id });
  if (!noted.length) throw new Refusal("That invoice isn't there.");
}

/** Drizzle's error quotes what it was writing, account number and all, so only SQLite's own is passed on. */
function withoutWhatWasCopied(error: unknown): never {
  throw new Error("The invoice wasn't given its number", {
    cause: error instanceof Error ? error.cause : undefined,
  });
}
