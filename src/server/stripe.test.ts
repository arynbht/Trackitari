import type Stripe from "stripe";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { first, ownerOf, testDatabase } from "@test/database";
import { invoices, invoiceTotals, payments, workspaces } from "@/db/schema";
import { saveLine, sendInvoice } from "./invoices";
import { closeCheckouts, handleStripeEvent } from "./stripe";

const { retrieve, expire, open, refundNow } = vi.hoisted(() => ({
  retrieve: vi.fn(),
  expire: vi.fn(),
  refundNow: vi.fn(),
  open: [] as { id: string; metadata: Record<string, string> }[],
}));
vi.mock("stripe", () => ({
  default: class {
    paymentIntents = { retrieve };
    refunds = { retrieve: refundNow };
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
  refundNow.mockReset();
  expire.mockReset().mockResolvedValue({});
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
  const say = (type: string, object: object) => {
    if (type.startsWith("refund.")) refundNow.mockResolvedValueOnce(object);
    return d.asServer((tx) =>
      handleStripeEvent(tx, { type, created: NOW.getTime() / 1000, data: { object } } as unknown as Stripe.Event),
    );
  };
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

test("a refund is owed again once it goes through, however often we are told", async () => {
  const { id, payment, say, pay, balance } = await setUp();
  await pay();
  const refund = { id: `re_${id}`, payment_intent: payment, amount: 1167 };
  await say("refund.created", { ...refund, status: "pending" });
  expect(await balance()).toBe(0);
  await say("refund.updated", { ...refund, status: "succeeded" });
  await say("refund.updated", { ...refund, status: "succeeded" });
  expect(await balance()).toBe(1167);
});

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

test("a refund the client's bank refuses is money you still have", async () => {
  const { id, payment, say, pay, balance } = await setUp();
  await pay();
  const refund = { id: `re_${id}`, payment_intent: payment, amount: 5000 };
  await say("refund.created", { ...refund, status: "succeeded" });
  expect(await balance()).toBe(5000);
  await say("refund.failed", { ...refund, status: "failed" });
  await say("refund.updated", { ...refund, status: "failed" });
  expect(await balance()).toBe(0);
});

test("a refund that failed before we heard of it changes nothing", async () => {
  const { id, payment, say, pay, balance } = await setUp();
  await pay();
  const refund = { id: `re_${id}`, payment_intent: payment, amount: 5000 };
  await say("refund.failed", { ...refund, status: "failed" });
  refundNow.mockResolvedValueOnce({ ...refund, status: "failed" });
  await say("refund.created", { ...refund, status: "succeeded" });
  expect(await balance()).toBe(0);
});

test("a refund that never went through changes nothing", async () => {
  const { id, payment, say, pay, balance } = await setUp();
  await pay();
  await say("refund.failed", { id: `re_${id}`, payment_intent: payment, amount: 5000, status: "failed" });
  expect(await balance()).toBe(0);
});

test("money for something else on the same Stripe account is left alone", async () => {
  const { ws, payment, say, pay } = await setUp();
  retrieve.mockResolvedValue({ metadata: {} });
  await pay({});
  await pay({ invoice: "order 12" });
  await say("refund.created", { id: "re_other", status: "succeeded", payment_intent: payment, amount: 100 });
  expect(await d.as(ws.owner, (tx) => tx.select().from(payments))).toEqual([]);
});

test("voiding closes that invoice's payment pages and no others", async () => {
  const { ws, id } = await setUp();
  const ours = { invoice: id };
  open.push(
    { id: "cs_just_paid", metadata: ours },
    { id: "cs_other", metadata: { invoice: "another" } },
    { id: "cs_ours", metadata: ours },
  );
  expire.mockRejectedValueOnce(new Error("Already complete"));
  await closeCheckouts(id, ws.id);
  expect(expire.mock.calls).toEqual([["cs_just_paid"], ["cs_ours"]]);
});

test("a payment is dated by the day it was where the business is", async () => {
  const { ws, pay } = await setUp();
  await d.db.update(workspaces).set({ timezone: "Asia/Tokyo" }).where(eq(workspaces.id, ws.id));
  await pay();
  const [row] = await d.as(ws.owner, (tx) => tx.select().from(payments));
  expect(row?.receivedOn).toBe("2026-12-10");
});
