import { atWork, ME } from "@test/at-work";
import { expect, test } from "vitest";
import { budgetAlerts, projectsWork } from "./budgets";
import { saveExpense } from "./expenses";
import { projects } from "./schema";

const NOW = new Date("2026-12-09T15:00:00Z");

test("a project speaks up at 80% of its budget, and again when it is gone", async () => {
  const { run, log, projectId } = await atWork({ budgetMinutes: 600 });
  const alerts = () => run((tx) => budgetAlerts(tx, ME, NOW));
  await log(7.5);
  expect(await alerts()).toEqual([]);
  await log(0.5);
  expect(await alerts()).toEqual([{ projectId, name: "Project", used: 0.8, says: "has used 8:00 of its 10:00." }]);
  await log(3);
  expect(await alerts()).toMatchObject([{ used: 1.1, says: "is 1:00 over its 10:00." }]);
});

test("a monthly budget counts this month only", async () => {
  const { run, log } = await atWork({ budgetMinutes: 600, budgetEvery: "month" });
  await log(9, { workDate: "2026-11-30" });
  expect(await run((tx) => budgetAlerts(tx, ME, NOW))).toEqual([]);
});

test("a project that is archived, or that nobody touched for two weeks, is left in peace", async () => {
  const { run, log } = await atWork({ budgetMinutes: 60 });
  await log(1, { workDate: "2026-11-24" });
  expect(await run((tx) => budgetAlerts(tx, ME, NOW))).toEqual([]);
  await log(1);
  expect(await run((tx) => budgetAlerts(tx, ME, NOW))).toHaveLength(1);
  await run((tx) => tx.update(projects).set({ archivedAt: NOW }));
  expect(await run((tx) => budgetAlerts(tx, ME, NOW))).toEqual([]);
});

test("a budget in money counts what the client pays back, with the percentage, and no cost of the person's own", async () => {
  const { run, log, clientId, projectId } = await atWork({ budgetCents: 100_000 });
  await log(5);
  const spend = (amountCents: number, billable: boolean) => {
    const about = { id: null, description: "Photos", category: "other" as const, clientId, projectId };
    const input = { ...about, day: "2026-12-08", billable, markupBasisPoints: 1_000, cost: { amountCents } };
    return run((tx) => saveExpense(tx, ME, input, NOW));
  };
  await spend(40_000, false);
  await spend(30_000, true);
  const work = (await run((tx) => projectsWork(tx, ME, NOW, { projectId }))).get(projectId);
  expect(work).toMatchObject({ cents: 83_000, expenseCents: 33_000 });
  expect(await run((tx) => budgetAlerts(tx, ME, NOW))).toMatchObject([{ says: "has used $830 of its $1,000." }]);
});
