import { expect, test } from "vitest";
import { lockedBecause, whyLocked } from "./locked";

test("open time isn't locked", () => {
  expect(whyLocked({ billed: false })).toBeNull();
  expect(lockedBecause({ all: 5, billed: 0 })).toBeNull();
});

test("one piece of time says what locks it and what to do", () => {
  expect(whyLocked({ billed: true })).toBe("This time is on an invoice, so it can't change. Cancel the invoice first.");
});

test("among many, it says how many and that nothing changed", () => {
  expect(lockedBecause({ all: 5, billed: 2 })).toBe(
    "Nothing was changed. Of these 5, 2 are on an invoice. Leave them out and try again.",
  );
  expect(lockedBecause({ all: 2, billed: 1 })).toMatch(/1 is on an invoice. Leave it out/);
});
