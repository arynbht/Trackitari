import "server-only";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { invoices, payments } from "@/db/schema";
import { formatMoney } from "@/domain/money";
import { localDate } from "@/domain/time";
import { Refusal } from "./action";
import { totalsOf } from "./invoices";
import type { Member } from "./member";

export type PaymentInput = {
  amountCents: number;
  method: (typeof payments.$inferInsert)["method"];
  receivedOn: string;
  note: string;
};

/** A payment someone writes down: a check, a transfer, cash. */
export async function recordPayment(
  tx: Db,
  member: Member,
  invoiceId: string,
  input: PaymentInput,
  now: Date,
): Promise<void> {
  const [invoice] = await tx
    .select({ sentAt: invoices.sentAt, voidedAt: invoices.voidedAt })
    .from(invoices)
    .where(and(eq(invoices.id, invoiceId), eq(invoices.workspaceId, member.workspaceId)))
    .for("update");
  if (!invoice) throw new Refusal("That invoice isn't there any more. Reload the page.");
  if (!invoice.sentAt) throw new Refusal("Send this invoice before you record a payment on it.");
  if (invoice.voidedAt) throw new Refusal("This invoice is void, so it can't take a payment.");
  const { balanceCents, currency } = await totalsOf(tx, invoiceId);
  if (balanceCents <= 0) throw new Refusal("This invoice is already paid.");
  if (input.amountCents > balanceCents) {
    throw new Refusal(`Only ${formatMoney(balanceCents, currency)} is left to pay on this invoice.`);
  }
  if (input.receivedOn > localDate(now, member.timezone)) {
    throw new Refusal("That date is in the future. Record the payment when it arrives.");
  }
  await tx.insert(payments).values({
    workspaceId: member.workspaceId,
    invoiceId,
    recordedBy: member.userId,
    ...input,
  });
}

/**
 * Money given back to a client who paid more than they owe, because of a credit, a second payment or a
 * void. It is written down as a payment below zero, so what came in and what went out both stay.
 */
export async function recordGivenBack(
  tx: Db,
  member: Member,
  invoiceId: string,
  { amountCents, ...input }: PaymentInput,
  now: Date,
): Promise<void> {
  const [invoice] = await tx
    .select({ voidedAt: invoices.voidedAt })
    .from(invoices)
    .where(and(eq(invoices.id, invoiceId), eq(invoices.workspaceId, member.workspaceId)))
    .for("update");
  if (!invoice) throw new Refusal("That invoice isn't there any more. Reload the page.");
  const { balanceCents, paidCents, currency } = await totalsOf(tx, invoiceId);
  const tooMuch = invoice.voidedAt ? paidCents : -balanceCents;
  if (tooMuch <= 0) throw new Refusal("Nothing was paid here that has to go back.");
  if (amountCents <= 0) throw new Refusal("Enter an amount, such as 250 or 99.50.");
  if (amountCents > tooMuch) {
    throw new Refusal(`Only ${formatMoney(tooMuch, currency)} was paid that has to go back.`);
  }
  if (input.receivedOn > localDate(now, member.timezone)) {
    throw new Refusal("That date is in the future. Write it down when you have given it back.");
  }
  await tx.insert(payments).values({
    workspaceId: member.workspaceId,
    invoiceId,
    recordedBy: member.userId,
    ...input,
    amountCents: -amountCents,
  });
}

export type StripeMoney = {
  /** Stripe's id for the payment or refund. The same one twice changes nothing. */
  externalId: string;
  invoiceId: string;
  workspaceId: string;
  /** Below zero for a refund. */
  amountCents: number;
  receivedOn: string;
  note: string;
};

/**
 * Money Stripe says has moved. It is written down whatever the invoice says now, because it really
 * did arrive: an invoice paid twice shows as overpaid, never as a payment that got lost.
 * Returns false when it was already known.
 */
export async function recordStripeMoney(service: Db, money: StripeMoney): Promise<boolean> {
  const added = await service
    .insert(payments)
    .values({ ...money, method: "card" })
    .onConflictDoNothing({ target: payments.externalId })
    .returning({ id: payments.id });
  return added.length > 0;
}
