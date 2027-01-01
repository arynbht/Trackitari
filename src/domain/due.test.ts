import { describe, expect, test } from "vitest";
import { dueLine } from "./due";

const due = (id: string, dueDate: string, balanceCents = 100) => ({ id, dueDate, balanceCents });

describe("the line of due dates", () => {
  test("invoices due the same day stack, the largest at the bottom", () => {
    const { stacks } = dueLine([due("a", "2026-12-30"), due("b", "2026-12-30", 300)], "2026-12-09", 13);
    expect(stacks).toHaveLength(1);
    expect(stacks[0]).toMatchObject({ cents: 400, rows: [{ id: "b" }, { id: "a" }] });
  });

  test("late ones are left of today and later ones to the right", () => {
    const { stacks, todayLeft } = dueLine([due("a", "2026-11-30"), due("b", "2026-12-30")], "2026-12-09", 13);
    expect(stacks[0]?.left).toBeLessThan(todayLeft);
    expect(stacks[1]?.left).toBeGreaterThan(todayLeft);
  });

  test("days close together never overlap or leave the line", () => {
    const rows = Array.from({ length: 6 }, (_, i) => due(`${i}`, `2026-12-${20 + i}`));
    const lefts = dueLine(rows, "2026-12-09", 13).stacks.map((s) => s.left);
    lefts.forEach((left, i) => {
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left + 13).toBeLessThanOrEqual(100.001);
      if (i) expect(left - (lefts[i - 1] ?? 0)).toBeGreaterThanOrEqual(12.999);
    });
  });

  test("nothing due still gives a line with today on it", () => {
    const line = dueLine([], "2026-12-09", 13);
    expect(line.stacks).toEqual([]);
    expect(line.todayLeft).toBeGreaterThan(0);
    expect(line.ticks.length).toBeGreaterThan(1);
  });
});
