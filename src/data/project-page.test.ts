import { describe, expect, test } from "vitest";
import { atWork, ME, only, toldWhy } from "@test/at-work";
import { projectsWork } from "./budgets";
import { monthsOf, usualTerms, yearOf } from "./client-year";
import { daysOf } from "./days";
import { billPrice, draftInvoice } from "./drafts";
import { cancelInvoice, issueInvoice } from "./invoices";
import { latestTime } from "./latest-time";
import { copyProject } from "./project-copy";
import { moneyOf, projectOf, termsOf, workByWeek } from "./project-page";
import { business, tasks, timeEntries, type projects } from "./schema";

const NOW = new Date("2026-12-09T15:00:00Z");
const TODAY = "2026-12-09";

async function setUp(agreed: Partial<typeof projects.$inferInsert> = {}) {
  const at = await atWork(agreed);
  const { run, projectId } = at;
  const work = async () => (await run((tx) => projectsWork(tx, ME, NOW, { projectId }))).get(projectId);
  const money = () =>
    run(async (tx) => {
      const found = await projectOf(tx, projectId);
      if (!found) throw new Error("No project");
      return moneyOf(tx, found.project);
    });
  await run((tx) => tx.update(business).set({ name: "Pike Software" }));
  const issue = (id: string) => run((tx) => issueInvoice(tx, ME, id, NOW));
  const cancel = (id: string) => run((tx) => cancelInvoice(tx, id, NOW));
  const invoiceHours = async () => {
    const id = await run((tx) => draftInvoice(tx, ME, at.clientId));
    await issue(id);
    return id;
  };
  return { ...at, work, money, issue, cancel, invoiceHours };
}

describe("a project against its budget", () => {
  test("a budget in money counts billable time only", async () => {
    const { log, work } = await setUp({ budgetCents: 100000 });
    await log(3);
    await log(5, { billable: false });
    expect(await work()).toMatchObject({ budget: { kind: "money", cents: 100000 }, minutes: 480, cents: 30000 });
  });

  test("a monthly one counts from the first of this month", async () => {
    const { log, work } = await setUp({ budgetMinutes: 240, budgetEvery: "month" });
    await log(3, { workDate: "2026-11-30" });
    await log(1, { workDate: "2026-12-01" });
    expect(await work()).toMatchObject({ minutes: 60, allMinutes: 240 });
  });

  test("its tasks say what they still need, at the project's rate", async () => {
    const { projectId, run, log, work } = await setUp({ rateCents: 9500 });
    const task = await run(async (tx) =>
      only(await tx.insert(tasks).values({ projectId, name: "Emails", estimateMinutes: 90 }).returning()),
    );
    await log(1, { taskId: task.id });
    expect((await work())?.tasks).toEqual([{ estimateMinutes: 90, minutes: 60, done: false, rateCents: 9500 }]);
  });
});

test("what is not billed is the hours, or the price when there is one", async () => {
  const hourly = await setUp();
  await hourly.log(2);
  await hourly.log(1, { billable: false });
  expect(await hourly.money()).toEqual({ earnedCents: 20000, openCents: 20000 });
  const priced = await setUp({ fixedCents: 180000, billable: false });
  await priced.log(2, { billable: false });
  expect(await priced.money()).toEqual({ earnedCents: 0, openCents: 180000 });
});

test("latest time says where each entry stands, and how many there are", async () => {
  const { projectId, clientId, log, run } = await setUp();
  await log(1, { workDate: "2026-12-01" });
  await log(2, { workDate: "2026-12-02" });
  await log(1, { workDate: "2026-12-04", billable: false });
  for (const which of [{ projectId }, { clientId }]) {
    const { count, entries } = await run((tx) => latestTime(tx, ME, which, 2));
    expect(count).toBe(3);
    expect(entries).toMatchObject([
      { date: "2026-12-04", standing: "free", cents: 0 },
      { date: "2026-12-02", standing: "open", cents: 20000, block: { projectName: "Project", minutes: 120 } },
    ]);
  }
});

test("time on an invoice says so on the day and in the latest time", async () => {
  const { projectId, log, run, invoiceHours, cancel } = await setUp();
  await log(1, { workDate: "2026-12-08" });
  const invoice = await invoiceHours();
  await log(2);
  const read = () =>
    run(async (tx) => ({
      latest: (await latestTime(tx, ME, { projectId }, 2)).entries,
      days: await daysOf(tx, ME, "2026-12-08", TODAY, NOW),
    }));
  expect(await read()).toMatchObject({
    latest: [
      { standing: "open", block: { billed: false } },
      { standing: "billed", block: { billed: true } },
    ],
    days: [{ blocks: [{ billed: true }] }, { blocks: [{ billed: false }] }],
  });
  await cancel(invoice);
  expect(await read()).toMatchObject({
    latest: [{ standing: "open" }, { standing: "open", block: { billed: false } }],
    days: [{ blocks: [{ billed: false }] }, { blocks: [{ billed: false }] }],
  });
});

test("hours on an invoice are no longer there to bill", async () => {
  const { log, money, invoiceHours, cancel } = await setUp();
  await log(2);
  const invoice = await invoiceHours();
  await log(1);
  expect(await money()).toEqual({ earnedCents: 30000, openCents: 10000 });
  await cancel(invoice);
  expect(await money()).toEqual({ earnedCents: 30000, openCents: 30000 });
});

test("a fixed price is there to bill until its invoice has a number", async () => {
  const { projectId, run, money, issue, cancel } = await setUp({ fixedCents: 180000, billable: false });
  const invoice = await run((tx) => billPrice(tx, ME, projectId));
  expect(await money()).toMatchObject({ openCents: 180000 });
  await issue(invoice);
  expect(await money()).toMatchObject({ openCents: 0 });
  await cancel(invoice);
  expect(await money()).toMatchObject({ openCents: 180000 });
});

test("the picture adds up each week at each rate", async () => {
  const { projectId, log, run } = await setUp();
  await log(1, { workDate: "2026-12-07" });
  await log(2, { workDate: "2026-12-13" });
  await log(1, { workDate: "2026-12-14" });
  expect(await run((tx) => workByWeek(tx, projectId, null))).toEqual([
    { week: "2026-12-07", minutes: 180, rateCents: 10000 },
    { week: "2026-12-14", minutes: 60, rateCents: 10000 },
  ]);
  expect(await run((tx) => workByWeek(tx, projectId, "2026-12-14"))).toHaveLength(1);
});

test("its terms are the rate that counts and the first day of work", async () => {
  const { projectId, log, run } = await setUp();
  expect(await run((tx) => termsOf(tx, projectId))).toEqual({ rateCents: 10000, firstDay: null });
  await log(1);
  await log(1, { workDate: "2026-11-02" });
  expect(await run((tx) => termsOf(tx, projectId))).toMatchObject({ firstDay: "2026-11-02" });
});

test("an address that leads to no project finds nothing", async () => {
  const { run } = await setUp();
  expect(await run((tx) => projectOf(tx, "nope"))).toBeNull();
  expect(await run((tx) => projectOf(tx, crypto.randomUUID()))).toBeNull();
});

test("a copy has the same terms and tasks, unfinished, and none of the time", async () => {
  const { projectId, clientId, log, run } = await setUp({ budgetMinutes: 600, rateCents: 9500 });
  const task = { projectId, name: "Emails", estimateMinutes: 90, position: 3, doneAt: NOW };
  await run((tx) => tx.insert(tasks).values(task));
  await log(1);
  const copy = (name: string) => run((tx) => copyProject(tx, { projectId, clientId, name, code: "" }));
  const id = await copy("Second");
  expect((await run((tx) => projectsWork(tx, ME, NOW, { projectId: id }))).get(id)).toMatchObject({
    budget: { kind: "hours", minutes: 600 },
    rateCents: 9500,
    allMinutes: 0,
    tasks: [{ estimateMinutes: 90, done: false }],
  });
  expect(await run((tx) => tx.$count(timeEntries))).toBe(1);
  expect(await toldWhy(copy("second"))).toBe("This client already has a project called Second.");
});

describe("a client's year", () => {
  test("each month's time is told apart by whether it is billed for", async () => {
    const { clientId, log, run } = await setUp();
    await log(2, { workDate: "2026-11-05" });
    await log(3, { workDate: "2026-12-05" });
    await log(4, { workDate: "2026-12-05", billable: false });
    await log(9, { workDate: "2025-12-31" });
    const months = await run((tx) => monthsOf(tx, clientId, TODAY));
    expect(months.map(({ month, state, minutes, cents }) => [month, state, minutes, cents]).sort()).toEqual([
      ["2026-11", "open", 120, 20000],
      ["2026-12", "free", 240, 0],
      ["2026-12", "open", 180, 30000],
    ]);
  });

  test("the year adds up what was worked and earned since January", async () => {
    const { clientId, log, run } = await setUp();
    await log(9, { workDate: "2025-12-31" });
    await log(1, { workDate: "2026-01-01" });
    await log(2, { billable: false });
    expect(await run((tx) => yearOf(tx, clientId, TODAY))).toEqual({ minutes: 180, earnedCents: 10000 });
    expect(await run(usualTerms)).toEqual({ rateCents: null, paymentTermsDays: 30, roundMinutes: null });
  });
});
