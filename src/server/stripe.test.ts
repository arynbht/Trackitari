import type Stripe from "stripe";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { first, ownerOf, testDatabase } from "@test/database";
import { invoices, invoiceTotals, payments } from "@/db/schema";
import { saveLine, sendInvoice } from "./invoices";
import { closeCheckouts, handleStripeEvent } from "./stripe";

const { retrieve, expire, open } = vi.hoisted(() => ({
  retrieve: vi.fn(),
  expire: vi.fn(),
  open: [] as { id: string; metadata: Record<string, string> }[],
}));
vi.mock("stripe", () => ({
  default: class {
    paymentIntents = { retrieve };
    checkout = { sessions: { list: () => open, expire } };
  },
}));

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());
beforeEach(() => {
  retrieve.mockReset();
  expire.mockReset();
  open.length = 0;
});
afterEach(() => vi.unstubAllEnvs());

const NOW = new Date("2026-12-09T18:47:00Z");

/** A sent invoice for $200 in the workspace that takes cards. */
async function setUp() {
  const ws = await d.workspace();
  const member = ownerOf(ws);
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_x");
  vi.stubEnv("STRIPE_WORKSPACE_ID", ws.id);
  const id = await d.as(ws.owner, async (tx) => {
    const { id } = first(
      await tx
        .insert(invoices)
        .values({ workspaceId: ws.id, clientId: ws.clientId, issueDate: "2026-12-09", dueDate: "2026-12-31" })
        .returning(),
    );
    await saveLine(tx, member, id, { description: "Setup", amountCents: 20000 });
    await sendInvoice(tx, member, id, NOW);
    return id;
  });
  const payment = `pi_${id}`;
  const say = (type: string, object: object) =>
    d.asServer((tx) =>
      handleStripeEvent(tx, { type, created: NOW.getTime() / 1000, data: { object } } as unknown as Stripe.Event),
    );
  const pay = (metadata: Record<string, string> = { invoice: id }) =>
    say("checkout.session.completed", {
      payment_intent: payment,
      payment_status: "paid",
      amount_total: 20000,
      currency: "usd",
      metadata,
    });
  const balance = async () =>
    first(await d.as(ws.owner, (tx) => tx.select().from(invoiceTotals).where(eq(invoiceTotals.invoiceId, id))))
      .balanceCents;
  return { ws, id, payment, say, pay, balance };
}

test("a refund Stripe tells of before the payment still counts", async () => {
  const { id, payment, say, pay, balance } = await setUp();
  retrieve.mockResolvedValue({ metadata: { invoice: id } });
  await say("refund.created", { id: `re_${id}`, status: "succeeded", payment_intent: payment, amount: 5000 });
  await pay();
  expect(await balance()).toBe(5000);
});

test("a disputed payment is owed again, until the dispute is won", async () => {
  const { id, payment, say, pay, balance } = await setUp();
  await pay();
  expect(await balance()).toBe(0);
  const dispute = { id: `dp_${id}`, payment_intent: payment, amount: 20000 };
  await say("charge.dispute.funds_withdrawn", dispute);
  await say("charge.dispute.funds_withdrawn", dispute);
  expect(await balance()).toBe(20000);
  await say("charge.dispute.funds_reinstated", dispute);
  expect(await balance()).toBe(0);
});

test("money for something else on the same Stripe account is left alone", async () => {
  const { ws, payment, say, pay } = await setUp();
  retrieve.mockResolvedValue({ metadata: {} });
  await pay({});
  await say("refund.created", { id: "re_other", status: "succeeded", payment_intent: payment, amount: 100 });
  expect(await d.as(ws.owner, (tx) => tx.select().from(payments))).toEqual([]);
});

test("voiding closes that invoice's payment pages and no others", async () => {
  const { ws, id } = await setUp();
  open.push({ id: "cs_ours", metadata: { invoice: id } }, { id: "cs_other", metadata: { invoice: "another" } });
  await closeCheckouts(id, ws.id);
  expect(expire.mock.calls).toEqual([["cs_ours"]]);
});
