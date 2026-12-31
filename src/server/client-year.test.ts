import { sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { testDatabase } from "@test/database";
import { projectAtWork } from "@test/project-work";
import { clientLinks, projects, recurringInvoices } from "@/db/schema";
import { billsOf, linkWorksUntil, monthsOf, repeatingBills, usualTerms, yearOf } from "./client-year";
import { newClientLink, turnOffClientLinks } from "./client-links";
import { draftInvoice, sendInvoice } from "./invoices";
import { creditInvoice } from "./invoices-credits";
import { billPrice } from "./invoices-prices";
import { recordPayment } from "./payments";

const NOW = new Date("2026-12-09T15:00:00Z");
const TODAY = "2026-12-09";
vi.mock("./clock", () => ({ now: () => NOW }));

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  vi.stubEnv("APP_URL", "https://app.test");
  d = await testDatabase();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await d.close();
});

async function setUp() {
  const at = await projectAtWork(d);
  const { clientId } = at.ws;
  const bill = async (day: string) => {
    const when = new Date(`${day}T12:00:00Z`);
    const id = await at.run((tx) => draftInvoice(tx, at.owner, clientId, when));
    await at.run((tx) => sendInvoice(tx, at.owner, id, when));
    return id;
  };
  const pay = (invoiceId: string, amountCents: number, receivedOn: string) =>
    at.run((tx) => recordPayment(tx, at.owner, invoiceId, { amountCents, receivedOn, method: "check", note: "" }, NOW));
  const bills = () =>
    at.run(async (tx) => {
      await tx.execute(sql`select set_config('app.now', ${NOW.toISOString()}, true)`);
      return billsOf(tx, at.owner, clientId);
    });
  return { ...at, clientId, bill, pay, bills };
}

test("each month's time is told apart by what became of it", async () => {
  const { owner, member, clientId, run, as, log, bill, pay } = await setUp();
  await log(1, { workDate: "2026-10-05" });
  await pay(await bill("2026-10-31"), 10000, "2026-11-09");
  await log(2, { workDate: "2026-11-05" });
  await bill("2026-11-30");
  await log(3, { workDate: "2026-12-05" });
  await log(4, { workDate: "2026-12-05", billable: false });
  await log(9, { workDate: "2025-12-31" });
  await log(1, { workDate: "2026-12-06", userId: member.userId });
  const months = await run((tx) => monthsOf(tx, owner, clientId, TODAY));
  const found = months.map(({ month, state, minutes, cents }) => [month, state, minutes, cents]).sort();
  expect(found).toEqual([
    ["2026-10", "paid", 60, 10000],
    ["2026-11", "sent", 120, 20000],
    ["2026-12", "free", 240, 0],
    ["2026-12", "open", 240, 40000],
  ]);
  expect(await as(member, (tx) => monthsOf(tx, member, clientId, TODAY))).toEqual([
    { month: "2026-12", state: "free", rateCents: 0, minutes: 60, cents: 0 },
  ]);
});

test("the year adds up what was worked, earned, paid and is still owed", async () => {
  const { owner, member, clientId, run, as, log, bill, pay, bills } = await setUp();
  await log(1, { workDate: "2025-12-05" });
  await log(1, { workDate: "2026-10-05" });
  const first = await bill("2026-10-31");
  await pay(first, 5000, "2026-11-02");
  await pay(first, 15000, "2026-11-09");
  await log(2, { workDate: "2026-11-05" });
  await pay(await bill("2026-11-30"), 5000, "2026-12-01");
  const rows = await bills();
  expect(
    rows.map(({ status, minutes, paidInDays, balanceCents }) => [status, minutes, paidInDays, balanceCents]),
  ).toEqual([
    ["sent", 120, null, 15000],
    ["paid", 120, 9, 0],
  ]);
  expect(await run((tx) => yearOf(tx, owner, clientId, rows))).toEqual({
    minutes: 180,
    earnedCents: 30000,
    spentCents: 0,
    paidCents: 25000,
    owedCents: 15000,
    paysInDays: 9,
  });
  expect(await as(member, (tx) => billsOf(tx, member, clientId))).toEqual([]);
  expect(await as(member, (tx) => yearOf(tx, member, clientId, []))).toBeNull();
});

test("a link to their page is said to work until its last one runs out or is turned off", async () => {
  const { owner, clientId, run } = await setUp();
  const until = () => run((tx) => linkWorksUntil(tx, owner, clientId));
  expect(await until()).toBeNull();
  await run((tx) => newClientLink(tx, owner, clientId, NOW));
  expect(await until()).toMatch(/^2027-12/);
  await run((tx) => turnOffClientLinks(tx, owner, clientId, NOW));
  expect(await until()).toBeNull();
  expect(await run((tx) => tx.select().from(clientLinks))).toHaveLength(1);
});

test("what repeats is listed until it is paused, and a member is shown none of it", async () => {
  const { ws, owner, member, clientId, run, as } = await setUp();
  const every = { workspaceId: ws.id, clientId, every: "month" as const, dayOfMonth: 1, nextOn: "2027-01-01" };
  await run((tx) =>
    tx.insert(recurringInvoices).values([
      { ...every, description: "Hosting", amountCents: 12000 },
      { ...every, description: "Old plan", amountCents: 5000, pausedAt: NOW },
    ]),
  );
  expect(await run((tx) => repeatingBills(tx, owner, clientId))).toEqual([
    { description: "Hosting", amountCents: 12000, every: "month" },
  ]);
  expect(await as(member, (tx) => repeatingBills(tx, member, clientId))).toEqual([]);
  expect((await as(member, (tx) => usualTerms(tx, member))).rateCents).toBeNull();
});

test("a fixed price and a credit count the way they do in Reports", async () => {
  const { ws, owner, clientId, run, log, bill } = await setUp();
  await log(10, { workDate: "2026-11-05" });
  const id = await bill("2026-11-30");
  await run((tx) => creditInvoice(tx, owner, id, { netCents: 40000, reason: "Too many" }, NOW));
  const price = await run(async (tx) => {
    const site = { workspaceId: ws.id, clientId, name: "Site", fixedCents: 90000, billable: false };
    return (await tx.insert(projects).values(site).returning())[0]!.id;
  });
  const draft = await run((tx) => billPrice(tx, owner, price, NOW));
  await run((tx) => sendInvoice(tx, owner, draft, NOW));
  expect(await run((tx) => yearOf(tx, owner, clientId, []))).toMatchObject({ earnedCents: 60000 + 90000 });
});
