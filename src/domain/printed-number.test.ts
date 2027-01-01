import { expect, test } from "vitest";
import { printedNumber } from "./printed-number";

test.each([
  [1042, "", 0, "1042"],
  [42, "INV-", 4, "INV-0042"],
  [10_042, "INV-", 4, "INV-10042"],
  [7, "2027/", 3, "2027/007"],
])("%i with “%s” and %i digits is printed as %s", (number, prefix, digits, printed) => {
  expect(printedNumber(number, { prefix, digits })).toBe(printed);
});
