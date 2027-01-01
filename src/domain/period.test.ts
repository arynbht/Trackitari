import { describe, expect, test } from "vitest";
import { periodFrom, type PeriodName } from "./period";

const cases: [PeriodName, string, string, string][] = [
  // A Wednesday.
  ["this-week", "2026-12-09", "2026-12-07", "2026-12-13"],
  ["last-week", "2026-12-09", "2026-11-30", "2026-12-06"],
  ["this-month", "2026-12-09", "2026-12-01", "2026-12-31"],
  ["last-month", "2026-12-09", "2026-11-01", "2026-11-30"],
  ["this-quarter", "2026-12-09", "2026-10-01", "2026-12-31"],
  ["this-year", "2026-12-09", "2026-01-01", "2026-12-31"],
  ["last-quarter", "2026-12-09", "2026-07-01", "2026-09-30"],
  ["last-year", "2026-12-09", "2025-01-01", "2025-12-31"],
  // A week that runs over a year end.
  ["this-week", "2027-01-01", "2026-12-28", "2027-01-03"],
  ["last-week", "2027-01-06", "2026-12-28", "2027-01-03"],
  ["last-month", "2027-01-15", "2026-12-01", "2026-12-31"],
  ["this-quarter", "2027-01-01", "2027-01-01", "2027-03-31"],
  ["last-quarter", "2027-01-01", "2026-10-01", "2026-12-31"],
  ["this-year", "2027-01-01", "2027-01-01", "2027-12-31"],
  // Leap days.
  ["this-month", "2028-02-10", "2028-02-01", "2028-02-29"],
  ["last-month", "2028-03-31", "2028-02-01", "2028-02-29"],
  ["this-week", "2028-02-29", "2028-02-28", "2028-03-05"],
  ["this-quarter", "2028-02-29", "2028-01-01", "2028-03-31"],
  ["this-month", "2027-02-10", "2027-02-01", "2027-02-28"],
];

describe("the period a report covers", () => {
  test.each(cases)("%s, asked on %s, runs from %s to %s", (name, today, from, to) => {
    expect(periodFrom(name, today)).toEqual({ from, to });
  });
});
