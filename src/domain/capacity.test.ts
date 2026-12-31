import { expect, test } from "vitest";
import { layOut } from "./capacity";

const MONDAY = "2026-12-07";

test("what tasks need fills this week's room first, then the weeks after it", () => {
  const { weeks, laterMinutes } = layOut({ weekMinutes: 600, workedMinutes: 500, neededMinutes: 900 }, MONDAY, 2);
  expect(weeks).toEqual([
    { monday: "2026-12-07", roomMinutes: 100, workedMinutes: 500, taskMinutes: 100 },
    { monday: "2026-12-14", roomMinutes: 600, workedMinutes: 0, taskMinutes: 600 },
  ]);
  expect(laterMinutes).toBe(200);
});

test("someone over their week, or with no week, has no room and never less than none", () => {
  expect(layOut({ weekMinutes: 600, workedMinutes: 700, neededMinutes: 60 }, MONDAY, 1)).toMatchObject({
    weeks: [{ roomMinutes: 0, taskMinutes: 0 }],
    laterMinutes: 60,
  });
  expect(layOut({ weekMinutes: 0, workedMinutes: 0, neededMinutes: 60 }, MONDAY, 3).laterMinutes).toBe(60);
});
