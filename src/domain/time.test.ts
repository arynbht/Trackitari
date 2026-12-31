import { expect, test } from "vitest";
import {
  addDays,
  daysBetween,
  formatClock,
  formatDate,
  formatMinutes,
  instantAt,
  localDate,
  minuteOfDay,
  weekStart,
} from "./time";

const NY = "America/New_York";

test("durations and clock times read the way people write them", () => {
  expect(formatMinutes(81)).toBe("1:21");
  expect(formatClock(827)).toBe("1:47");
  expect(formatClock(0, true)).toBe("12:00 am");
  expect(formatDate("2026-12-09", "long")).toBe("Wednesday, December 9");
});

test("late evening is still today where the person is", () => {
  const evening = new Date("2026-12-10T03:30:00Z");
  expect(localDate(evening, NY)).toBe("2026-12-09");
  expect(minuteOfDay(evening, NY)).toBe(22 * 60 + 30);
});

test("a local time and its instant agree on both sides of a clock change", () => {
  for (const date of ["2026-03-07", "2026-03-08", "2026-03-09", "2026-11-01", "2026-12-09"]) {
    const at = instantAt(date, 13 * 60 + 47, NY);
    expect([localDate(at, NY), minuteOfDay(at, NY)]).toEqual([date, 827]);
  }
});

test("weeks start on Monday", () => {
  expect(weekStart("2026-12-09")).toBe("2026-12-07");
  expect(weekStart("2026-12-07")).toBe("2026-12-07");
  expect(weekStart("2027-01-03")).toBe("2026-12-28");
  expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  expect(daysBetween("2026-11-30", "2026-12-09")).toBe(9);
});
