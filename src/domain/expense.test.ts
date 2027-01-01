import { describe, expect, test } from "vitest";
import { byCategory, byMonth, chargeOf, parsePercent, spanFrom, spanName, yearPicture, type Category } from "./expense";

const TODAY = "2026-12-09";
const spent = (day: string, amountCents: number, category: Category = "travel", color: string | null = "sun") => ({
  day,
  amountCents,
  category,
  client: color ? { color } : null,
});

test("a client pays the cost with the percentage on top, to the cent", () => {
  expect(chargeOf(4_500, 0)).toBe(4_500);
  expect(chargeOf(4_500, 1_000)).toBe(4_950);
  expect(chargeOf(333, 1_250)).toBe(375);
});

test.each([
  ["", 0],
  ["10", 1_000],
  ["12.5 %", 1_250],
  ["100", 10_000],
  ["101", null],
  ["-5", null],
  ["ten", null],
])("%j on top is %s", (text, points) => expect(parsePercent(text)).toBe(points));

describe("the days that are shown", () => {
  test.each([
    [null, "2026", "2026-01-01", "2026-12-31"],
    ["2025", "2025", "2025-01-01", "2025-12-31"],
    ["2026-12", "December 2026", "2026-12-01", "2026-12-31"],
    ["2024-02", "February 2024", "2024-02-01", "2024-02-29"],
    ["2027", "2026", "2026-01-01", "2026-12-31"],
    ["2026-13", "2026", "2026-01-01", "2026-12-31"],
    ["next", "2026", "2026-01-01", "2026-12-31"],
  ])("for %j are all of %s", (asked, name, from, to) => {
    const span = spanFrom(asked, TODAY);
    expect(span).toMatchObject({ from, to });
    expect(spanName(span)).toBe(name);
  });
});

test("expenses add up by category, the most first, and by month in the order given", () => {
  const all = [
    spent("2026-12-04", 4_500),
    spent("2026-12-02", 1_250, "software"),
    spent("2026-11-20", 9_000, "software"),
  ];
  expect(byCategory(all)).toEqual([
    { category: "software", cents: 10_250 },
    { category: "travel", cents: 4_500 },
  ]);
  expect(byMonth(all).map(({ month, cents }) => [month, cents])).toEqual([
    ["2026-12", 5_750],
    ["2026-11", 9_000],
  ]);
});

test("the picture has twelve months, as tall as what was spent, with the person's own costs on top", () => {
  const picture = yearPicture(
    [spent("2026-12-04", 1_000, "travel", null), spent("2026-12-02", 3_000), spent("2026-11-20", 2_000)],
    2026,
  );
  expect(picture).toHaveLength(12);
  expect(picture[0]).toEqual({ month: "2026-01", cents: 0, tall: 0, parts: [] });
  expect(picture[10]).toMatchObject({ month: "2026-11", tall: 0.5 });
  expect(picture[11]).toMatchObject({
    tall: 1,
    parts: [
      { color: "sun", share: 0.75 },
      { color: null, share: 0.25 },
    ],
  });
});
