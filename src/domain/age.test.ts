import { expect, test } from "vitest";
import { AGES, ageOf } from "./age";
import { formatMonth, monthFrom } from "./month-start";

test.each([
  ["2026-12-09", "Last 30 days"],
  ["2026-12-20", "Last 30 days"],
  ["2026-11-09", "Last 30 days"],
  ["2026-11-08", "31 to 60 days"],
  ["2026-10-10", "31 to 60 days"],
  ["2026-10-09", "61 to 90 days"],
  ["2026-09-10", "61 to 90 days"],
  ["2026-09-09", "Over 90 days"],
])("work from %s is %s", (day, age) => {
  expect(AGES[ageOf(day, "2026-12-09")]).toBe(age);
});

test("months count over the end of a year, from any day in them", () => {
  expect(monthFrom("2026-12-31", 1)).toBe("2027-01-01");
  expect(monthFrom("2026-01-31", -11)).toBe("2025-02-01");
  expect(formatMonth("2026-12-01")).toBe("December 2026");
  expect(formatMonth("2026-12-01", "short")).toBe("Dec");
});
