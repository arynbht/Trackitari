import { atWork, ME } from "@test/at-work";
import { expect, test } from "vitest";
import { budgetAlerts } from "./budgets";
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
