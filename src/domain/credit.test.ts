import { describe, expect, test } from "vitest";
import { creditParts, taxOn } from "./credit";

const of = (netCents: number, basisPoints: number) => ({
  netCents,
  totalCents: netCents + taxOn(netCents, basisPoints),
});

describe("a credit", () => {
  test("for part of an invoice carries that part's tax", () => {
    expect(creditParts(of(100_00, 550), 550, 40_00)).toEqual({
      netCents: 40_00,
      taxCents: 2_20,
      totalCents: 42_20,
    });
  });

  test("for all of it comes to exactly what the invoice did", () => {
    expect(creditParts(of(234_567, 825), 825, 234_567).totalCents).toBe(of(234_567, 825).totalCents);
  });

  test("never comes to more than what is left", () => {
    expect(creditParts({ netCents: 500, totalCents: 500 }, 0, 900).totalCents).toBe(500);
  });

  test.each([550, 825, 1900, 333, 0])("one after another, at %i, they end at nothing owed", (basisPoints) => {
    for (const total of [1, 99, 1000, 10_001, 234_567]) {
      for (const pieces of [2, 3, 7]) {
        const left = of(total, basisPoints);
        const each = Math.max(1, Math.floor(total / pieces));
        for (let i = 0; i < pieces - 1 && left.netCents > each; i++) {
          const { netCents, totalCents } = creditParts(left, basisPoints, each);
          left.netCents -= netCents;
          left.totalCents -= totalCents;
          expect(left.totalCents).toBeGreaterThanOrEqual(0);
        }
        const last = creditParts(left, basisPoints, left.netCents);
        expect(last.totalCents).toBe(left.totalCents);
        expect(last.netCents).toBe(left.netCents);
        expect(Math.abs(last.taxCents - taxOn(last.netCents, basisPoints))).toBeLessThanOrEqual(pieces);
      }
    }
  });
});
