import "server-only";
import { and, eq, isNotNull } from "drizzle-orm";
import Stripe from "stripe";
import type { Db } from "@/db/client";
import { invoices, payments } from "@/db/schema";
import { localDate } from "@/domain/time";
import type { InvoiceDocument } from "./document";
import { env } from "./env";
import { recordStripeMoney } from "./payments";

/** Card payments go to one Stripe account, so only its own workspace may offer them. */
export const takesCards = (workspaceId: string): boolean => env.demo || env.stripe?.workspaceId === workspaceId;

/** Opens Stripe's own payment page for what is left on an invoice, and gives its address. */
export async function checkoutUrl(invoice: InvoiceDocument, workspaceId: string, page: string): Promise<string> {
  if (!env.stripe || !takesCards(workspaceId)) throw new Error("This workspace doesn't take cards");
  const session = await new Stripe(env.stripe.secretKey).checkout.sessions.create({
    mode: "payment",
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
      return refunded(service, event.data.object, event.created);
  }
}

/** The invoice a payment is for, only if it belongs to the workspace this account collects for. */
async function invoiceFor(service: Db, id: string | undefined) {
  if (!id || !env.stripe) return null;
  const [invoice] = await service
    .select({ id: invoices.id, workspaceId: invoices.workspaceId, currency: invoices.currency })
    .from(invoices)
    .where(and(eq(invoices.id, id), eq(invoices.workspaceId, env.stripe.workspaceId), isNotNull(invoices.sentAt)));
  return invoice ?? null;
}

const dayOf = (seconds: number) => localDate(new Date(seconds * 1000), "UTC");

async function paid(service: Db, session: Stripe.Checkout.Session, created: number): Promise<void> {
  const externalId = idOf(session.payment_intent);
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
    receivedOn: dayOf(created),
    note: "Paid by card",
  });
}

async function refunded(service: Db, refund: Stripe.Refund, created: number): Promise<void> {
  const payment = idOf(refund.payment_intent);
  if (refund.status !== "succeeded" || !payment) return;
  const [original] = await service
    .select({ invoiceId: payments.invoiceId, workspaceId: payments.workspaceId })
    .from(payments)
    .where(eq(payments.externalId, payment));
  // Money this app never recorded, such as a payment taken in Stripe by hand.
  if (!original) return;
  await recordStripeMoney(service, {
    ...original,
    externalId: refund.id,
    amountCents: -refund.amount,
    receivedOn: dayOf(created),
    note: "Refunded to the card",
  });
}
