import { expect, test } from "vitest";
import type { Block, DayBlocks } from "./day";
import { monthBeside, monthDays, monthFrom, monthGrid, monthHeadline } from "./month";
import { addDays, daysBetween } from "./time";

const TODAY = "2026-12-09";

const block = (over: Partial<Block>): Block => ({
  id: "a",
  kind: "done",
  projectId: "booking",
  projectName: "Online booking",
  clientName: "Harbor Dental",
  color: "sun",
  start: 540,
  minutes: 60,
  chargeMinutes: over.minutes ?? 60,
  rateCents: 12000,
  note: "",
  source: "",
  billable: true,
  billed: false,
  ...over,
});

const december = (blocks: Record<string, Block[]>): DayBlocks[] => {
  const { from, to } = monthDays("2026-12");
  return Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => {
    const date = addDays(from, i);
    return { date, blocks: blocks[date] ?? [], commits: [] };
  });
};

test("a month that isn't one, or hasn't come yet, is this month", () => {
  expect(monthFrom("2026-02", TODAY)).toBe("2026-02");
  for (const bad of [undefined, "2026-13", "2027-01", "x", ["2026-02"], "1900-01"]) {
    expect(monthFrom(bad, TODAY)).toBe("2026-12");
  }
});

test("the months on both sides, over a year end and after a short month", () => {
  expect(monthBeside("2027-01", -1)).toBe("2026-12");
  expect(monthBeside("2026-12", 1)).toBe("2027-01");
  expect(monthBeside("2026-01", 1)).toBe("2026-02");
  expect(monthBeside("2026-02", 1)).toBe("2026-03");
});

test("a month is drawn as whole weeks", () => {
  expect(monthDays("2026-12")).toEqual({ from: "2026-11-30", to: "2027-01-03" });
  expect(monthDays("2027-02")).toEqual({ from: "2027-02-01", to: "2027-02-28" });
});

test("a day shows its hours by client, and drafts and plans don't count", () => {
  const weeks = monthGrid(
    december({
      "2026-12-08": [
        block({ minutes: 30 }),
        block({ minutes: 90, clientName: "Northline Freight", color: "coral" }),
        block({ minutes: 45, kind: "missing" }),
        block({ minutes: 45, kind: "planned" }),
      ],
    }),
    "2026-12",
  );
  expect(weeks).toHaveLength(5);
  const day = weeks[1]?.days[1];
  expect(day).toMatchObject({ date: "2026-12-08", minutes: 120, cents: 24000 });
  expect(day?.shares.map((share) => share.clientName)).toEqual(["Northline Freight", "Harbor Dental"]);
});

test("the weeks add up to the month, so days of the month before don't count", () => {
  const weeks = monthGrid(december({ "2026-11-30": [block({})], "2026-12-01": [block({})] }), "2026-12");
  expect(weeks[0]).toMatchObject({ minutes: 60, cents: 12000 });
  expect(weeks[0]?.days[0]).toMatchObject({ inMonth: false, minutes: 60 });
  expect(monthHeadline(weeks, "2026-12", TODAY, "USD")).toBe("1:00 in December, worth $120.");
});

test("a month with no money or no time says only what is true", () => {
  expect(monthHeadline(monthGrid(december({}), "2026-12"), "2026-12", TODAY, "USD")).toBe(
    "Nothing logged in December.",
  );
  const own = monthGrid(december({ "2026-12-01": [block({ rateCents: 0 })] }), "2026-12");
  expect(monthHeadline(own, "2026-12", "2027-01-05", "USD")).toBe("1:00 in December 2026.");
});
