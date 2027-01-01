import { expect, test } from "vitest";
import { AGES, ageOf, LATENESS, latenessOf } from "./age";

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

test.each([
  ["2026-12-09", "Not late"],
  ["2026-12-08", "Up to 30 days late"],
  ["2026-11-09", "Up to 30 days late"],
  ["2026-11-08", "31 to 60 days"],
  ["2026-09-09", "Over 90 days"],
])("an invoice due %s is: %s", (dueDate, late) => {
  expect(LATENESS[latenessOf(dueDate, "2026-12-09")]).toBe(late);
});
