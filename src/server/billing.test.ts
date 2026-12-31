import { eq, sql } from "drizzle-orm";
import Stripe from "stripe";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { first, ownerOf, refusal, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { billedTime, clients, expenses, invoiceLines, payments, timeEntries } from "@/db/schema";
import { newClientLink, turnOffClientLinks } from "./client-links";
import { invoiceForClient, invoiceForMember, linkOwner } from "./document";
import * as billing from "./invoices";
import { recordPayment } from "./payments";
import { handleStripeEvent, readStripeEvent } from "./stripe";
import { hashToken } from "./tokens";
import { approveWeek } from "./team";
import { unbilledByClient } from "./unbilled";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());
afterEach(() => vi.unstubAllEnvs());

const NOW = new Date("2026-12-09T18:47:00Z");
const TODAY = "2026-12-09";

/** A workspace with 1:30 and 0:10 to bill at $100, 1:00 that isn't billable, and a $45 expense. */
async function setUp() {
  const ws = await d.workspace();
  const member = ownerOf(ws);
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);
  const entry = { workspaceId: ws.id, userId: ws.owner, projectId: ws.projectId, source: "typed" as const };
  await run(async (tx) => {
    await tx.insert(timeEntries).values([
      { ...entry, workDate: "2026-12-02", minutes: 90, note: "First" },
      { ...entry, workDate: "2026-12-01", minutes: 10, note: "Earlier" },
      { ...entry, workDate: "2026-12-03", minutes: 60, note: "Free", billable: false },
    ]);
    await tx.insert(expenses).values({
      workspaceId: ws.id,
      userId: ws.owner,
      projectId: ws.projectId,
      spentOn: "2026-12-03",
      description: "Messages",
      amountCents: 4500,
    });
  });
  const draft = () => run((tx) => billing.draftInvoice(tx, member, ws.clientId, NOW));
  const send = (id: string) => run((tx) => billing.sendInvoice(tx, member, id, NOW));
  const read = async (id: string) => {
    const found = await run((tx) => invoiceForMember(tx, member, id));
    if (!found) throw new Error("No invoice");
    return found.document;
  };
  const unbilled = async () => (await run((tx) => unbilledByClient(tx, ws.id)))[0]?.cents ?? 0;
  const pay = (id: string, amountCents: number, receivedOn = TODAY) =>
    run((tx) => recordPayment(tx, member, id, { amountCents, method: "bank", receivedOn, note: "" }, NOW));
  return { ws, member, run, draft, send, read, unbilled, pay };
}

describe("drafting", () => {
  test("a team member's hours wait for approval, and a manager's don't", async () => {
    const { ws, member, run, draft, read, unbilled } = await setUp();
    const log = async (role: "manager" | "member", minutes: number) => {
      const userId = await d.join(ws.id, role);
      const entry = { workspaceId: ws.id, userId, projectId: ws.projectId, workDate: "2026-12-04", minutes };
      await d.as(userId, (tx) => tx.insert(timeEntries).values({ ...entry, source: "typed", note: role }));
      return userId;
    };
    await log("manager", 60);
    const helper = await log("member", 120);
    expect(await unbilled()).toBe(21167 + 10000);
    const notes = async () => (await read(await draft())).lines.map((line) => line.description);
    expect(await notes()).toEqual(["Earlier", "First", "Messages", "manager"]);
    await run((tx) => approveWeek(tx, member, helper, "2026-11-30"));
    expect(await unbilled()).toBe(20000);
    expect(await notes()).toContain("member");
  });

  test("takes everything billable, in order, and nothing twice", async () => {
    const { draft, read, unbilled } = await setUp();
    expect(await unbilled()).toBe(21167);
    const id = await draft();
    const invoice = await read(id);
    expect(invoice.lines.map((l) => [l.workDate, l.description, l.amountCents])).toEqual([
      ["2026-12-01", "Earlier", 1667],
      ["2026-12-02", "First", 15000],
      ["2026-12-03", "Messages", 4500],
    ]);
    expect(invoice).toMatchObject({ status: "draft", number: null, totalCents: 21167, dueDate: "2027-01-08" });
    expect(await unbilled()).toBe(0);
    expect(await draft()).toBe(id);
    expect((await read(id)).lines).toHaveLength(3);
  });

  test("new hours join the open draft", async () => {
    const { ws, run, draft, read } = await setUp();
    const id = await draft();
    await run((tx) =>
      tx.insert(timeEntries).values({
        workspaceId: ws.id,
        userId: ws.owner,
        projectId: ws.projectId,
        source: "typed",
        workDate: TODAY,
        minutes: 60,
      }),
    );
    expect(await draft()).toBe(id);
    expect((await read(id)).totalCents).toBe(31167);
  });

  test("two people drafting at once make one invoice", async () => {
    const { ws, draft, run, member } = await setUp();
    const [a, b] = await Promise.all([draft(), draft()]);
    expect(a).toBe(b);
    expect(await run((tx) => billing.listInvoices(tx, member, ws.clientId))).toHaveLength(1);
  });

  test("a line taken off goes back to not billed, and its time can change again", async () => {
    const { run, member, draft, read, unbilled } = await setUp();
    const id = await draft();
    const line = (await read(id)).lines.find((l) => l.description === "First");
    await run((tx) => billing.removeLine(tx, member, id, line?.id ?? ""));
    expect(await unbilled()).toBe(15000);
    await run((tx) => tx.update(timeEntries).set({ minutes: 120 }).where(eq(timeEntries.note, "First")));
    await draft();
    expect((await read(id)).totalCents).toBe(26167);
  });

  test("deleting a draft lets everything go", async () => {
    const { run, member, draft, unbilled } = await setUp();
    const id = await draft();
    await run((tx) => billing.deleteDraft(tx, member, id));
    expect(await unbilled()).toBe(21167);
  });

  test("an hourly line keeps its amount, a line of your own can change", async () => {
    const { run, member, draft, read } = await setUp();
    const id = await draft();
    const hourly = first((await read(id)).lines);
    await run(async (tx) => {
      await billing.saveLine(tx, member, id, { id: hourly.id, description: "Reworded", amountCents: 999999 });
      await billing.saveLine(tx, member, id, { description: "Setup fee", amountCents: 10000 });
    });
    const { lines } = await read(id);
    expect(lines[0]).toMatchObject({ description: "Reworded", amountCents: 1667 });
    expect(lines.at(-1)).toMatchObject({ description: "Setup fee", amountCents: 10000, heading: "" });
  });

  test("tax is on the amount after the discount, and the discount has a limit", async () => {
    const { run, member, draft, read } = await setUp();
    const id = await draft();
    const input = { termsDays: 14, discountCents: 1167, taxBasisPoints: 550, note: "Thanks" };
    await run((tx) => billing.updateDraft(tx, member, id, input));
    expect(await read(id)).toMatchObject({ taxCents: 1100, totalCents: 21100, dueDate: "2026-12-23" });
    const tooMuch = run((tx) => billing.updateDraft(tx, member, id, { ...input, discountCents: 21168 }));
    expect(await refusal(tooMuch)).toMatch(/more than the invoice/);
  });

  test("a client with nothing to bill gets no empty draft, and strangers get nothing", async () => {
    const { ws, run, member } = await setUp();
    const other = await d.workspace();
    const [client] = await run((tx) =>
      tx.insert(clients).values({ workspaceId: ws.id, name: "New one" }).returning({ id: clients.id }),
    );
    const nothing = run((tx) => billing.draftInvoice(tx, member, client?.id ?? "", NOW));
    expect(await refusal(nothing)).toBe("There is nothing to bill New one for yet.");
    expect(await run((tx) => billing.listInvoices(tx, member))).toHaveLength(0);
    const theirs = run((tx) => billing.draftInvoice(tx, member, other.clientId, NOW));
    expect(await refusal(theirs)).toMatch(/access/);
    const teammate = await d.join(ws.id, "member");
    const asMember = d.as(teammate, (tx) => billing.draftInvoice(tx, member, ws.clientId, NOW));
    expect(await refusal(asMember)).toMatch(/access/);
  });
});

describe("sending", () => {
  test("numbers it, dates it today, keeps the terms and locks it", async () => {
    const { run, member, draft, send, read } = await setUp();
    const id = await draft();
    expect(await send(id)).toBe("INV-0001");
    expect(await read(id)).toMatchObject({
      number: "INV-0001",
      status: "sent",
      issueDate: TODAY,
      dueDate: "2027-01-08",
      periodStart: "2026-12-01",
      periodEnd: "2026-12-03",
    });
    expect(await refusal(send(id))).toMatch(/already sent/);
    const change = run((tx) => billing.saveLine(tx, member, id, { description: "Extra", amountCents: 1 }));
    expect(await refusal(change)).toMatch(/already sent/);
  });

  test("a send that fails leaves no gap in the numbers", async () => {
    const { run, member, draft, send } = await setUp();
    const id = await draft();
    const fails = run(async (tx) => {
      await billing.sendInvoice(tx, member, id, NOW);
      throw new Error("Lost the connection");
    });
    expect(await refusal(fails)).toBe("Lost the connection");
    expect(await send(id)).toBe("INV-0001");
  });

  test("an empty draft can't be sent", async () => {
    const { run, member, draft, send, read } = await setUp();
    const id = await draft();
    for (const line of (await read(id)).lines) await run((tx) => billing.removeLine(tx, member, id, line.id));
    expect(await refusal(send(id))).toMatch(/comes to nothing/);
  });

  test("voiding lets the hours go, and is refused once money has come in", async () => {
    const { run, member, draft, send, read, unbilled, pay } = await setUp();
    const cancel = (id: string) => run((tx) => billing.voidInvoice(tx, member, id, "Wrong client", NOW));
    const id = await draft();
    expect(await refusal(cancel(id))).toMatch(/still a draft/);
    await send(id);
    await cancel(id);
    expect(await read(id)).toMatchObject({ status: "void", voidReason: "Wrong client" });
    expect(await unbilled()).toBe(21167);
    const again = await draft();
    expect(again).not.toBe(id);
    expect(await send(again)).toBe("INV-0002");
    await pay(again, 100);
    expect(await refusal(cancel(again))).toMatch(/has been paid/);
  });
});

describe("payments", () => {
  test("part by part until it is paid, and never more than is owed", async () => {
    const { draft, send, read, pay } = await setUp();
    const id = await draft();
    expect(await refusal(pay(id, 100))).toMatch(/Send this invoice/);
    await send(id);
    await pay(id, 10000);
    expect(await read(id)).toMatchObject({ status: "sent", balanceCents: 11167 });
    expect(await refusal(pay(id, 11168))).toBe("Only $111.67 is left to pay on this invoice.");
    expect(await refusal(pay(id, 100, "2026-12-10"))).toMatch(/future/);
    await pay(id, 11167);
    expect(await read(id)).toMatchObject({ status: "paid", balanceCents: 0 });
    expect(await refusal(pay(id, 1))).toMatch(/already paid/);
  });

  test("two people recording the same check can't both succeed", async () => {
    const { draft, send, read, pay } = await setUp();
    const id = await draft();
    await send(id);
    const done = await Promise.allSettled([pay(id, 21167), pay(id, 21167)]);
    expect(done.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await read(id)).paidCents).toBe(21167);
  });
});

describe("the client's page", () => {
  test("shows sent invoices only, to someone with a live link only", async () => {
    vi.stubEnv("APP_URL", "https://app.example");
    const { ws, run, member, draft, send } = await setUp();
    const url = await run((tx) => newClientLink(tx, member, ws.clientId, NOW));
    const token = url.replace("https://app.example/c/", "");
    const id = await draft();
    const open = (secret = token) =>
      d.asLink(hashToken(secret), async (tx) => {
        const owner = await linkOwner(tx);
        return owner && { owner, invoice: await invoiceForClient(tx, owner, id) };
      });
    expect(await open()).toMatchObject({ owner: { clientId: ws.clientId }, invoice: null });
    await send(id);
    expect((await open())?.invoice).toMatchObject({ number: "INV-0001", totalCents: 21167, lines: { length: 3 } });
    expect(await open("a guess")).toBeNull();

    const other = await setUp();
    const theirs = await other.draft();
    await other.send(theirs);
    const peek = await d.asLink(hashToken(token), async (tx) => {
      const owner = await linkOwner(tx);
      return owner && invoiceForClient(tx, owner, theirs);
    });
    expect(peek).toBeNull();

    await run((tx) => turnOffClientLinks(tx, member, ws.clientId, NOW));
    expect(await open()).toBeNull();
  });
});

describe("Stripe", () => {
  const SECRET = "whsec_test";
  const setUpStripe = async () => {
    const s = await setUp();
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);
    vi.stubEnv("STRIPE_WORKSPACE_ID", s.ws.id);
    const id = await s.draft();
    await s.send(id);
    const session = (over = {}) => ({
      payment_status: "paid",
      payment_intent: `pi_${id}`,
      amount_total: 21167,
      currency: "usd",
      metadata: { invoice: id },
      ...over,
    });
    const event = (type: string, object: object) =>
      ({ type, created: NOW.getTime() / 1000, data: { object } }) as unknown as Stripe.Event;
    const hear = (type: string, object: object) => d.asServer((tx) => handleStripeEvent(tx, event(type, object)));
    return { ...s, id, session, hear };
  };

  test("only a message signed with the secret is read", () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);
    vi.stubEnv("STRIPE_WORKSPACE_ID", "ws");
    const payload = JSON.stringify({ id: "evt_1", object: "event", type: "refund.created" });
    const signed = Stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
    expect(readStripeEvent(payload, signed)?.id).toBe("evt_1");
    expect(readStripeEvent(payload.replace("evt_1", "evt_2"), signed)).toBeNull();
    const forged = Stripe.webhooks.generateTestHeaderString({ payload, secret: "whsec_guess" });
    expect(readStripeEvent(payload, forged)).toBeNull();
    expect(readStripeEvent(payload, null)).toBeNull();
  });

  test("a payment told twice is written down once, and a refund takes it back", async () => {
    const { id, session, hear, read } = await setUpStripe();
    await hear("checkout.session.completed", session());
    await hear("checkout.session.completed", session());
    expect(await read(id)).toMatchObject({ status: "paid", payments: { length: 1 } });
    const refund = { id: `re_${id}`, status: "succeeded", payment_intent: `pi_${id}`, amount: 1167 };
    await hear("refund.created", { ...refund, status: "pending" });
    await hear("refund.updated", refund);
    await hear("refund.updated", refund);
    expect(await read(id)).toMatchObject({ paidCents: 20000, balanceCents: 1167 });
  });

  test("a bank payment that hasn't cleared doesn't count", async () => {
    const { id, session, hear, read } = await setUpStripe();
    await hear("checkout.session.completed", session({ payment_status: "unpaid" }));
    expect((await read(id)).paidCents).toBe(0);
  });

  test("never collects for another workspace, or in another currency", async () => {
    const { session, hear } = await setUpStripe();
    const other = await setUp();
    const theirs = await other.draft();
    await other.send(theirs);
    const wrong = hear("checkout.session.completed", session({ metadata: { invoice: theirs } }));
    expect(await refusal(wrong)).toMatch(/no invoice here/);
    expect(await refusal(hear("checkout.session.completed", session({ currency: "eur" })))).toMatch(/in eur/);
    const rows = await d.db.select().from(payments).where(eq(payments.invoiceId, theirs));
    expect(rows).toHaveLength(0);
  });
});

test("every billed hour points at the line that charges for it", async () => {
  const { draft } = await setUp();
  const id = await draft();
  const loose = await d.db
    .select({ id: billedTime.id })
    .from(billedTime)
    .leftJoin(invoiceLines, eq(invoiceLines.id, billedTime.lineId))
    .where(sql`${billedTime.invoiceId} = ${id} and ${invoiceLines.id} is null`);
  expect(loose).toHaveLength(0);
});
