import { describe, expect, test } from "vitest";
import { binSize, earningBins } from "./bins";

const row = (date: string, clientId: string, cents: number) => ({
  date,
  clientId,
  clientName: clientId,
  color: "sun",
  cents,
});

describe("a period cut into columns", () => {
  test("days for a month, weeks for a quarter, months for a year", () => {
    expect(binSize("2026-12-01", "2026-12-31")).toBe("day");
    expect(binSize("2026-10-01", "2026-12-31")).toBe("week");
    expect(binSize("2026-01-01", "2026-12-31")).toBe("month");
    expect(earningBins([], "2026-01-01", "2026-12-31")).toHaveLength(12);
  });

  test("adds up each client, in the same order in every column", () => {
    const rows = [row("2026-12-01", "b", 100), row("2026-12-01", "a", 200), row("2026-12-01", "b", 50)];
    const bins = earningBins([...rows, row("2026-12-03", "b", 10)], "2026-12-01", "2026-12-03");
    expect(bins.map((b) => b.cents)).toEqual([350, 0, 10]);
    expect(bins[0]?.parts.map((p) => [p.clientId, p.cents])).toEqual([
      ["a", 200],
      ["b", 150],
    ]);
  });

  test("a week that starts before the period still holds its first days", () => {
    const [first] = earningBins([row("2026-10-01", "a", 100)], "2026-10-01", "2026-12-31");
    expect(first).toMatchObject({ from: "2026-09-28", cents: 100 });
  });
});
