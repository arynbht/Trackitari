import { afterAll, beforeAll, expect, test } from "vitest";
import { testDatabase } from "@test/database";
import { Refusal } from "../action";
import { capacityReport } from "./capacity";
import { books, TODAY } from "./reports-fixture";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

test("shows this week's hours against each person's week, and lays what their tasks still need after them", async () => {
  const b = await books(d);
  await b.terms(b.sam, { weekMinutes: 600 });
  const taskId = await b.task({ name: "Calendar", assignedTo: b.sam, estimateMinutes: 1000 });
  await b.hour({ taskId, minutes: 100, workDate: "2026-11-01" }, b.sam);
  await b.hour({ taskId, minutes: 200, workDate: "2026-12-07" }, b.sam);
  await b.task({ name: "Done already", assignedTo: b.sam, estimateMinutes: 5000, doneAt: new Date() });
  await b.task({ name: "No estimate", assignedTo: b.sam, position: 2 });
  await b.task({ name: "Whose?", estimateMinutes: 90 });

  const { plans, sheet, tasks, title, attention } = await b.run((tx) => capacityReport(tx, b.owner, TODAY));
  const sam = plans.find((plan) => plan.userId === b.sam);
  expect(sam?.weekMinutes).toBe(600);
  expect(sam?.weeks.map((week) => [week.monday, week.workedMinutes, week.taskMinutes])).toEqual([
    ["2026-12-07", 200, 400],
    ["2026-12-14", 0, 300],
    ["2026-12-21", 0, 0],
    ["2026-12-28", 0, 0],
  ]);
  expect(sheet.about.join(" ")).toContain("Nobody has set the week of Jordan Pike, so it counts as 40 hours.");
  expect(tasks.sections.map((section) => [section.group[0], section.rows.map((row) => row.cells.slice(2))])).toEqual([
    [
      "Sam Whitlow",
      [
        [1000, 300, 700],
        [null, 0, null],
      ],
    ],
    ["Nobody yet", [[90, 0, 90]]],
  ]);
  expect(title).toBe("Your team has 46:40 left this week, and tasks for 6:40 of it.");
  expect(attention).toBe("1:30 of tasks are nobody's yet.");
});

test("a member is refused, because a week and its hours are part of someone's terms", async () => {
  const b = await books(d);
  await expect(b.asSam((tx) => capacityReport(tx, b.member, TODAY))).rejects.toThrow(Refusal);
});
