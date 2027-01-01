import { describe, expect, test } from "vitest";
import { copyDay, dayBars } from "./copies";
import { instantAt } from "./time";

const ZONE = "America/New_York";
const at = (date: string, minutes: number) => instantAt(date, minutes, ZONE).getTime();

describe("the picture of the last 14 days", () => {
  const copies = [
    { at: at("2026-12-09", 900), entries: 412 },
    { at: at("2026-12-09", 544), entries: 400 },
    // 11:30 at night there is already the next day in London.
    { at: at("2026-12-07", 23 * 60 + 30), entries: 398 },
    { at: at("2026-11-26", 500), entries: 300 },
    { at: at("2026-11-25", 500), entries: 299 },
  ];
  const bars = dayBars(copies, "2026-12-09", ZONE);

  test("has one day for each of the last 14, the oldest first", () => {
    expect(bars).toHaveLength(14);
    expect(bars[0]?.date).toBe("2026-11-26");
    expect(bars[13]?.date).toBe("2026-12-09");
  });

  test("shows each day's last copy, on the person's own day", () => {
    expect(bars[13]?.last?.entries).toBe(412);
    expect(bars[11]?.last?.entries).toBe(398);
    expect(bars[0]?.last?.entries).toBe(300);
  });

  test("leaves a day without a copy empty", () => {
    expect(bars[12]).toEqual({ date: "2026-12-08", last: null });
  });
});

test("a copy's day is named the way a person would say it", () => {
  const day = (date: string) => copyDay(at(date, 600), "2026-12-09", ZONE);
  expect(day("2026-12-09")).toBe("today");
  expect(day("2026-12-08")).toBe("yesterday");
  expect(day("2026-12-04")).toBe("Friday");
  expect(day("2026-12-03")).toBe("Thursday");
  expect(day("2026-12-02")).toBe("Dec 2");
  expect(day("2025-12-09")).toBe("Dec 9, 2025");
});
