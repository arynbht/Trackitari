import type Stripe from "stripe";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { first, ownerOf, testDatabase } from "@test/database";
import { invoiceTotals } from "@/db/schema";
import { invoiceForMember } from "./document";
import { draftInvoice, saveLine, sendInvoice, updateDraft } from "./invoices";
import { creditInvoice } from "./invoices-credits";
import { checkoutUrl, handleStripeEvent } from "./stripe";

const { create } = vi.hoisted(() => ({ create: vi.fn(async () => ({ url: "https://pay.example" })) }));
vi.mock("stripe", () => ({
  default: class {
    checkout = { sessions: { create } };
  },
}));

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());
afterEach(() => vi.unstubAllEnvs());

const NOW = new Date("2026-12-09T18:47:00Z");

/** A sent invoice for $200 of which $50 is credited. */
async function setUp() {
  const ws = await d.workspace();
  const member = ownerOf(ws);
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_x");
  vi.stubEnv("STRIPE_WORKSPACE_ID", ws.id);
  const { id, creditId } = await d.as(ws.owner, async (tx) => {
    const id = await draftInvoice(tx, member, ws.clientId, NOW, { emptyIsFine: true });
    await saveLine(tx, member, id, { description: "Setup", amountCents: 20_000 });
    await updateDraft(tx, member, id, { termsDays: 365, discountCents: 0, taxBasisPoints: 0, note: "" });
    await sendInvoice(tx, member, id, NOW);
    return { id, creditId: await creditInvoice(tx, member, id, { netCents: 5000, reason: "Too much" }, NOW) };
  });
  const pay = (invoice: string, amount: number) => {
    const object = {
      payment_intent: `pi_${invoice}`,
      payment_status: "paid",
      amount_total: amount,
      currency: "usd",
      metadata: { invoice },
    };
    const event = { type: "checkout.session.completed", created: NOW.getTime() / 1000, data: { object } };
    return d.asServer((tx) => handleStripeEvent(tx, event as unknown as Stripe.Event));
  };
  const totals = async (which = id) =>
    first(await d.as(ws.owner, (tx) => tx.select().from(invoiceTotals).where(eq(invoiceTotals.invoiceId, which))));
  const document = async () => (await d.as(ws.owner, (tx) => invoiceForMember(tx, member, id)))!.document;
  return { ws, id, creditId, pay, totals, document };
}

test("a card is asked for what is left after the credit", async () => {
  const { ws, document } = await setUp();
  await checkoutUrl(await document(), ws.id, "https://time.example/c/x");
  const asked = { line_items: [{ price_data: { unit_amount: 15_000 } }] };
  expect(create.mock.calls.at(-1)).toMatchObject([asked]);
});

test("a card payment made before the credit is kept, and shows as paid too much", async () => {
  const { id, pay, totals } = await setUp();
  await pay(id, 20_000);
  expect(await totals()).toMatchObject({ status: "paid", paidCents: 20_000, balanceCents: -5000 });
});

test("a payment that names a credit is never written on it", async () => {
  const { creditId, pay, totals } = await setUp();
  await pay(creditId, 5000).catch(() => {});
  expect(await totals(creditId)).toMatchObject({ paidCents: 0 });
});
