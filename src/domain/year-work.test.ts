import { expect, test } from "vitest";
import { monthsOfWork, usualWeek, weeksOf, yearFrom } from "./year-work";

const day = (date: string, hours: number, billable = hours) => ({
  date,
  minutes: hours * 60,
  billableMinutes: billable * 60,
});

test("a year is every week it touches, and a week counts only its days in the year", () => {
  const weeks = weeksOf(2026, [day("2026-01-01", 2), day("2026-12-31", 3), day("2027-01-01", 8)]);
  expect(weeks).toHaveLength(53);
  expect(weeks[0]).toMatchObject({ monday: "2025-12-29", minutes: 120, daysWorked: 1 });
  expect(weeks.at(-1)).toMatchObject({ monday: "2026-12-28", minutes: 180, daysWorked: 1 });
  expect(weeks[0]?.days.map((one) => one.inYear)).toEqual([false, false, false, true, true, true, true]);
});

test("a usual week leaves out the weeks off", () => {
  const weeks = weeksOf(2026, [day("2026-03-02", 30), day("2026-03-03", 5), day("2026-06-01", 20)]);
  expect(usualWeek(weeks)).toBe(27.5 * 60);
  expect(usualWeek(weeksOf(2026, []))).toBe(0);
});

test("each month says how many days had work, and how much of it was billable", () => {
  expect(monthsOfWork([day("2026-03-02", 3, 1), day("2026-02-03", 5), day("2026-03-04", 2)])).toEqual([
    { month: "2026-02", daysWorked: 1, minutes: 300, billableMinutes: 300 },
    { month: "2026-03", daysWorked: 2, minutes: 300, billableMinutes: 180 },
  ]);
});

test.each([
  ["2025", 2025],
  ["2027", 2026],
  ["soon", 2026],
  [null, 2026],
])("the year asked for as %s is %d", (asked, year) => {
  expect(yearFrom(asked, "2026-12-09")).toBe(year);
});
