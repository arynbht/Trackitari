import "server-only";
import { and, eq, isNotNull } from "drizzle-orm";
import Stripe from "stripe";
import { z } from "zod";
import type { Db } from "@/db/client";
import { invoices, payments, workspaces } from "@/db/schema";
import { localDate } from "@/domain/time";
import { now } from "./clock";
import type { InvoiceDocument } from "./document";
import { env } from "./env";
import { logFailure } from "./log";
import { recordStripeMoney } from "./payments";

const AN_HOUR = 60 * 60;

/** Card payments go to one Stripe account, so only its own workspace may offer them. */
export const takesCards = (workspaceId: string): boolean => env.demo || env.stripe?.workspaceId === workspaceId;

/** Opens Stripe's own payment page for what is left on an invoice, and gives its address. */
export async function checkoutUrl(invoice: InvoiceDocument, workspaceId: string, page: string): Promise<string> {
  if (!env.stripe || !takesCards(workspaceId)) throw new Error("This workspace doesn't take cards");
  const session = await new Stripe(env.stripe.secretKey).checkout.sessions.create({
    mode: "payment",
    // What is owed can change, so the page doesn't stay open for the usual day.
    expires_at: Math.floor(now().getTime() / 1000) + AN_HOUR,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: invoice.currency.toLowerCase(),
          unit_amount: invoice.balanceCents,
          product_data: { name: `Invoice ${invoice.number} from ${invoice.from.name}` },
        },
      },
    ],
    payment_intent_data: { metadata: { invoice: invoice.id } },
    metadata: { invoice: invoice.id },
    success_url: `${page}?paid=1`,
    cancel_url: page,
  });
  if (!session.url) throw new Error("Stripe gave no payment page");
  return session.url;
}

/** Closes the payment pages still open for an invoice, for when it is void or less is owed than they ask. */
export async function closeCheckouts(invoiceId: string, workspaceId: string): Promise<void> {
  if (!env.stripe || !takesCards(workspaceId)) return;
  const { sessions } = new Stripe(env.stripe.secretKey).checkout;
  for await (const session of sessions.list({ status: "open", limit: 100 })) {
    if (session.metadata?.invoice !== invoiceId) continue;
    // One that was paid or closed a moment ago can't be closed, and the rest still have to be.
    await sessions.expire(session.id).catch((error: unknown) => logFailure("Closing a payment page failed", error));
  }
}

/** A message from Stripe, or null when it wasn't signed by Stripe. */
export function readStripeEvent(body: string, signature: string | null): Stripe.Event | null {
  if (!env.stripe || !signature) return null;
  try {
    return Stripe.webhooks.constructEvent(body, signature, env.stripe.webhookSecret);
  } catch {
    return null;
  }
}

const idOf = (thing: string | { id: string } | null | undefined) => (typeof thing === "string" ? thing : thing?.id);

/** Writes down what a Stripe message says has been paid or given back. Anything else is ignored. */
export async function handleStripeEvent(service: Db, event: Stripe.Event): Promise<void> {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      return paid(service, event.data.object, event.created);
    case "refund.created":
    case "refund.updated":
    case "refund.failed":
      return refunded(service, event.data.object, event.created);
    case "charge.dispute.funds_withdrawn":
      return disputed(service, event.data.object, event.created, -1);
    case "charge.dispute.funds_reinstated":
      return disputed(service, event.data.object, event.created, 1);
  }
}

/** The invoice a payment is for, only if it belongs to the workspace this account collects for. */
async function invoiceFor(service: Db, id: string | undefined) {
  if (!env.stripe || !z.uuid().safeParse(id).success) return null;
  const [invoice] = await service
    .select({ id: invoices.id, workspaceId: invoices.workspaceId, currency: invoices.currency })
    .from(invoices)
    .where(
      and(
        eq(invoices.id, id!),
        eq(invoices.workspaceId, env.stripe.workspaceId),
        eq(invoices.kind, "invoice"),
        isNotNull(invoices.sentAt),
      ),
    );
  return invoice ?? null;
}

/** The day it was where the business is, because that is the year it is taxed in. */
async function dayOf(service: Db, workspaceId: string, seconds: number): Promise<string> {
  const [place] = await service
    .select({ timezone: workspaces.timezone })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  return localDate(new Date(seconds * 1000), place?.timezone ?? "UTC");
}

async function paid(service: Db, session: Stripe.Checkout.Session, created: number): Promise<void> {
  const externalId = idOf(session.payment_intent);
  // A payment page this app didn't open.
  if (!z.uuid().safeParse(session.metadata?.invoice).success) return;
  if (session.payment_status !== "paid" || !externalId || !session.amount_total) return;
  const invoice = await invoiceFor(service, session.metadata?.invoice);
  if (!invoice) throw new Error(`Stripe payment ${externalId} is for no invoice here`);
  if (invoice.currency.toLowerCase() !== session.currency) {
    throw new Error(`Stripe payment ${externalId} is in ${session.currency}, not ${invoice.currency}`);
  }
  await recordStripeMoney(service, {
    externalId,
    invoiceId: invoice.id,
    workspaceId: invoice.workspaceId,
    amountCents: session.amount_total,
    receivedOn: await dayOf(service, invoice.workspaceId, created),
    note: "Paid by card",
  });
}

/**
 * The invoice a card payment was for. Stripe can tell of a refund before the payment itself, so a payment
 * not written down yet is looked up there. Null for money this app never asked for.
 */
async function paidFor(service: Db, payment: string) {
  const [known] = await service
    .select({ invoiceId: payments.invoiceId, workspaceId: payments.workspaceId })
    .from(payments)
    .where(eq(payments.externalId, payment));
  if (known || !env.stripe) return known ?? null;
  const { metadata } = await new Stripe(env.stripe.secretKey).paymentIntents.retrieve(payment);
  const invoice = await invoiceFor(service, metadata.invoice);
  return invoice ? { invoiceId: invoice.id, workspaceId: invoice.workspaceId } : null;
}

async function refunded(service: Db, told: Stripe.Refund, created: number): Promise<void> {
  if (!env.stripe) return;
  // Stripe's messages can come in any order, so how the refund stands is asked, not taken from the message.
  const refund = await new Stripe(env.stripe.secretKey).refunds.retrieve(told.id);
  const payment = idOf(refund.payment_intent);
  if (!payment) return;
  if (refund.status === "failed" || refund.status === "canceled") return refundCameBack(service, refund, created);
  if (refund.status !== "succeeded") return;
  const original = await paidFor(service, payment);
  if (!original) return;
  await recordStripeMoney(service, {
    ...original,
    externalId: refund.id,
    amountCents: -refund.amount,
    receivedOn: await dayOf(service, original.workspaceId, created),
    note: "Refunded to the card",
  });
}

/** A refund can be refused by the client's bank days later. If it was written down, the money is back here. */
async function refundCameBack(service: Db, refund: Stripe.Refund, created: number): Promise<void> {
  const [given] = await service
    .select({ invoiceId: payments.invoiceId, workspaceId: payments.workspaceId })
    .from(payments)
    .where(eq(payments.externalId, refund.id));
  if (!given) return;
  await recordStripeMoney(service, {
    ...given,
    externalId: `${refund.id}/failed`,
    amountCents: refund.amount,
    receivedOn: await dayOf(service, given.workspaceId, created),
    note: "The refund didn't go through, so the money came back",
  });
}

/** The client's bank took a payment back, or gave it back after the dispute was won. */
async function disputed(service: Db, dispute: Stripe.Dispute, created: number, sign: 1 | -1): Promise<void> {
  const payment = idOf(dispute.payment_intent);
  const original = payment ? await paidFor(service, payment) : null;
  if (!original) return;
  await recordStripeMoney(service, {
    ...original,
    externalId: `${dispute.id}/${sign < 0 ? "taken" : "returned"}`,
    amountCents: sign * dispute.amount,
    receivedOn: await dayOf(service, original.workspaceId, created),
    note: sign < 0 ? "Taken back by the client's bank after a dispute" : "Returned after the dispute was won",
  });
}
