import { ME } from "@test/at-work";
import { atBilling } from "@test/billing";
import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { billPrice } from "../drafts";
import { cancelInvoice } from "../invoices";
import { memoryStore } from "../memory";
import { business, clients, projects } from "../schema";
import { unbilledByClient } from "../unbilled";
import { fillSample } from "@/sample/fill";
import { earnings, type Earning } from "./earnings";
import { hasOtherCurrency } from "./invoices-around";

const DECEMBER = { from: "2026-12-01", to: "2026-12-31" };
const JANUARY = { from: "2027-01-01", to: "2027-01-31" };
const EVER = { from: "2000-01-01", to: "2099-12-31" };

const sums = (rows: Earning[]) => {
  const add = (of: "minutes" | "billableMinutes" | "earnedCents" | "billedCents" | "paidCents") =>
    rows.reduce((sum, row) => sum + row[of], 0);
  return { minutes: add("minutes"), earned: add("earnedCents"), billed: add("billedCents"), paid: add("paidCents") };
};

async function begin(agreed: Parameters<typeof atBilling>[0] = {}) {
  const work = await atBilling(agreed);
  const during = async (period: typeof DECEMBER) => work.run((tx) => earnings(tx, ME, period));
  return { ...work, during, sumsOf: async (period: typeof DECEMBER) => sums(await during(period)) };
}

test("work counts when it was done, its invoice on the day it is dated, and the money when it arrives", async () => {
  const { log, invoice, pay, sumsOf } = await begin();
  await log(2, { workDate: "2026-12-30" });
  const id = await invoice("2027-01-02");
  await pay(id, 20_000, "2027-02-01");
  expect(await sumsOf(DECEMBER)).toEqual({ minutes: 120, earned: 20_000, billed: 0, paid: 0 });
  expect(await sumsOf(JANUARY)).toEqual({ minutes: 0, earned: 0, billed: 20_000, paid: 0 });
  expect(await sumsOf({ from: "2027-02-01", to: "2027-02-28" })).toEqual({
    minutes: 0,
    earned: 0,
    billed: 0,
    paid: 20_000,
  });
});

test("time that isn't billable, or is still running, earns nothing", async () => {
  const { log, during } = await begin();
  await log(1, { billable: false });
  await log(1, { minutes: null, startedAt: new Date("2026-12-09T10:00:00Z") });
  expect(await during(DECEMBER)).toMatchObject([{ minutes: 60, billableMinutes: 0, earnedCents: 0 }]);
});

test("a discount comes off the work it was given on, and tax is nobody's earnings", async () => {
  const { log, invoice, pay, sumsOf } = await begin();
  await log(1);
  await log(2);
  const id = await invoice("2026-12-10", { discountCents: 1_000, taxBasisPoints: 1_000 });
  expect(await sumsOf(DECEMBER)).toEqual({ minutes: 180, earned: 29_000, billed: 29_000, paid: 0 });
  // Three payments that don't divide evenly still come to exactly what was billed.
  for (const cents of [10_001, 7_333, 14_566]) await pay(id, cents, "2026-12-20");
  expect((await sumsOf(DECEMBER)).paid).toBe(29_000);
});

test("a line the person wrote counts on the invoice's day, with no project", async () => {
  const { invoice, during } = await begin();
  await invoice("2026-12-10", { own: [["Hosting", 5_000]] });
  const rows = await during(DECEMBER);
  expect(sums(rows)).toEqual({ minutes: 0, earned: 5_000, billed: 5_000, paid: 0 });
  expect(rows.every((row) => row.projectId === null && row.clientName === "Harbor")).toBe(true);
});

test("a fixed price counts the day it is invoiced, and the hours behind it earn nothing more", async () => {
  const { projectId, log, invoice, during } = await begin({ fixedCents: 180_000, billable: false });
  await log(10, { billable: false });
  expect(sums(await during(DECEMBER))).toMatchObject({ minutes: 600, earned: 0 });
  await invoice("2026-12-10", { then: (tx) => billPrice(tx, ME, projectId) });
  const rows = await during(DECEMBER);
  expect(sums(rows)).toEqual({ minutes: 600, earned: 180_000, billed: 180_000, paid: 0 });
  expect(rows.every((row) => row.projectId === projectId)).toBe(true);
  expect(rows.reduce((sum, row) => sum + row.billableMinutes, 0)).toBe(600);
});

test("a canceled invoice was never billed, and its hours are still worth their rate", async () => {
  const { run, log, invoice, sumsOf } = await begin();
  await log(1);
  const id = await invoice("2026-12-10", { discountCents: 5_000 });
  await run((tx) => cancelInvoice(tx, id, new Date("2026-12-11T12:00:00Z")));
  expect(await sumsOf(DECEMBER)).toEqual({ minutes: 60, earned: 10_000, billed: 0, paid: 0 });
});

test("money in a currency the person no longer uses is left out, and is known to be", async () => {
  const { run, log, invoice } = await begin();
  await log(1);
  await invoice("2026-12-10");
  await run((tx) => tx.update(business).set({ currency: "EUR" }));
  const euros = { ...ME, currency: "EUR" };
  expect(sums(await run((tx) => earnings(tx, euros, DECEMBER)))).toEqual({
    minutes: 60,
    earned: 0,
    billed: 0,
    paid: 0,
  });
  expect(await run((tx) => hasOtherCurrency(tx, euros, DECEMBER))).toBe(true);
  expect(await run((tx) => hasOtherCurrency(tx, ME, DECEMBER))).toBe(false);
});

test("hours on an invoice that aren't in the log count for their project on the day they were worked", async () => {
  const { store } = await memoryStore();
  await store.write(fillSample);
  const rows = await store.read((tx) => earnings(tx, ME, { from: "2026-10-01", to: "2026-10-31" }));
  expect(sums(rows)).toEqual({ minutes: 600, earned: 94_000, billed: 94_000, paid: 0 });
  expect(new Set(rows.filter((row) => row.clientId).map((row) => row.projectName))).toEqual(new Set(["Order form"]));
});

test("over all time, what was earned is what was billed and what still can be", async () => {
  const { store } = await memoryStore();
  await store.write(fillSample);
  const { earned, billed } = sums(await store.read((tx) => earnings(tx, ME, EVER)));
  const open = (await store.read(unbilledByClient)).reduce((sum, row) => sum + row.cents, 0);
  expect(earned).toBe(billed + open);
  expect(open).toBeGreaterThan(0);
});

test("a project that moved on to a new name keeps the hours on its old invoices", async () => {
  const { run, clientId, projectId, log, invoice, during } = await begin();
  await log(1);
  await invoice("2026-12-10");
  await run((tx) => tx.update(projects).set({ name: "New name" }).where(eq(projects.id, projectId)));
  await run((tx) => tx.update(clients).set({ name: "Harbor Dental" }).where(eq(clients.id, clientId)));
  expect(new Set((await during(DECEMBER)).map((row) => `${row.clientName} ${row.projectName}`))).toEqual(
    new Set(["Harbor Dental New name"]),
  );
});
