import { describe, expect, test } from "vitest";
import { formatMileRate, formatMiles, mileageAmount, parseMileRate, parseMiles } from "./mileage";

describe("miles", () => {
  test.each([
    ["12", 120],
    ["12.4", 124],
    ["1,204.5", 12045],
  ])("%s is read", (text, tenths) => expect(parseMiles(text)).toBe(tenths));

  test.each(["", "0", "0.0", "-3", "12.45", "ten", "1e3"])("%j is not miles", (text) =>
    expect(parseMiles(text)).toBeNull(),
  );
});

describe("a rate for each mile", () => {
  test.each([
    ["0.70", 700],
    [".7", 700],
    ["$0.725", 725],
    ["1", 1000],
  ])("%s is read", (text, tenths) => expect(parseMileRate(text)).toBe(tenths));

  test.each(["", ".", "0", "-1", "0.7255", "70 cents", "100"])("%j is not a rate", (text) =>
    expect(parseMileRate(text)).toBeNull(),
  );
});

test("miles times the rate is money to the cent, with half a cent rounded up", () => {
  expect(mileageAmount(124, 700)).toBe(868);
  expect(mileageAmount(10, 725)).toBe(73);
  expect(mileageAmount(1, 700)).toBe(7);
});

test("miles and rates in words", () => {
  expect(formatMiles(124)).toBe("12.4 miles");
  expect(formatMiles(10)).toBe("1 mile");
  expect(formatMileRate(700)).toBe("$0.70");
  expect(formatMileRate(725, "EUR")).toBe("€0.725");
});
