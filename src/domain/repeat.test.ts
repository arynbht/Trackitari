import { describe, expect, test } from "vitest";
import { aMonthOf, covers, nextAfter, onDayOf, onOrAfter, ordinal, type Every } from "./repeat";

const run = (date: string, every: Every, times: number) => {
  const dates = [date];
  for (let i = 0; i < times; i++) dates.push(nextAfter(dates[i]!, every));
  return dates.slice(1);
};

describe("the next bill", () => {
  test("a month later is the same day, also over a year's end and through February", () => {
    expect(run("2026-12-28", "month", 3)).toEqual(["2027-01-28", "2027-02-28", "2027-03-28"]);
  });

  test("a leap year's extra day moves no monthly bill", () => {
    expect(run("2028-01-28", "month", 2)).toEqual(["2028-02-28", "2028-03-28"]);
  });

  test("a week later is seven days, over a month's end and over February 29", () => {
    expect(run("2026-12-28", "week", 1)).toEqual(["2027-01-04"]);
    expect(run("2028-02-24", "week", 2)).toEqual(["2028-03-02", "2028-03-09"]);
    expect(run("2027-02-24", "week", 1)).toEqual(["2027-03-03"]);
    expect(nextAfter("2028-02-29", "week")).toBe("2028-03-07");
  });

  test("a quarter later is three months, and four of them are a year", () => {
    expect(run("2026-11-28", "quarter", 4)).toEqual(["2027-02-28", "2027-05-28", "2027-08-28", "2027-11-28"]);
  });

  test("a year later is the same day, into a leap year and out of it", () => {
    expect(run("2027-02-28", "year", 2)).toEqual(["2028-02-28", "2029-02-28"]);
    expect(run("2027-03-01", "year", 2)).toEqual(["2028-03-01", "2029-03-01"]);
  });

  test.each(["2028-02-29", "2027-01-31"])("%s can't repeat by the month, because not every month has it", (date) => {
    expect(() => nextAfter(date, "month")).toThrow(RangeError);
  });
});

test("a bill that waited moves on in its own steps, never to a day it wouldn't fall on", () => {
  expect(onOrAfter("2026-10-01", "month", "2026-12-09")).toBe("2027-01-01");
  expect(onOrAfter("2026-10-01", "quarter", "2026-12-09")).toBe("2027-01-01");
  expect(onOrAfter("2025-03-15", "year", "2026-12-09")).toBe("2027-03-15");
  expect(onOrAfter("2026-11-30", "week", "2026-12-09")).toBe("2026-12-14");
  expect(onOrAfter("2026-12-09", "week", "2026-12-09")).toBe("2026-12-09");
});

test("the day of the month changes and the month stays", () => {
  expect(onDayOf("2027-01-01", 9)).toBe("2027-01-09");
});

test("a line says which time it is for", () => {
  expect(covers("2027-01-04", "week")).toBe("week of January 4, 2027");
  expect(covers("2027-01-15", "month")).toBe("January 2027");
  expect(covers("2026-11-28", "quarter")).toBe("November 2026 to January 2027");
  expect(covers("2027-01-01", "year")).toBe("January 2027 to December 2027");
});

test("every kind of bill can be counted by the month", () => {
  expect(aMonthOf(12000, "month")).toBe(12000);
  expect(aMonthOf(30000, "quarter")).toBe(10000);
  expect(aMonthOf(120000, "year")).toBe(10000);
  expect(Math.round(aMonthOf(10000, "week"))).toBe(43482);
});

test("a day of the month is said as people say it", () => {
  expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 28].map(ordinal).join(" ")).toBe(
    "1st 2nd 3rd 4th 11th 12th 13th 21st 22nd 23rd 28th",
  );
});
