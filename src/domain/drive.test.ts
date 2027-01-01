import { describe, expect, test } from "vitest";
import {
  distanceAmount,
  formatDistance,
  formatDistanceRate,
  parseDistance,
  parseDistanceRate,
  typedDistanceRate,
} from "./drive";

describe("a distance", () => {
  test.each([
    ["12", 120],
    ["12.4", 124],
    ["1,204.5", 12045],
  ])("%s is read", (text, tenths) => expect(parseDistance(text)).toBe(tenths));

  test.each(["", "0", "0.0", "-3", "12.45", "ten", "1e3"])("%j is not one", (text) =>
    expect(parseDistance(text)).toBeNull(),
  );
});

describe("a rate for each mile", () => {
  test.each([
    ["0.70", 700],
    [".7", 700],
    ["$0.725", 725],
    ["1", 1000],
  ])("%s is read", (text, rate) => expect(parseDistanceRate(text)).toBe(rate));

  test.each(["", ".", "0", "-1", "0.7255", "70 cents", "100"])("%j is not a rate", (text) =>
    expect(parseDistanceRate(text)).toBeNull(),
  );

  test.each([
    [700, "0.70"],
    [725, "0.725"],
    [null, ""],
  ])("%s is shown to be changed as %j", (rate, text) => expect(typedDistanceRate(rate)).toBe(text));
});

test("the distance times the rate is money to the cent, with half a cent rounded up", () => {
  expect(distanceAmount(124, 700)).toBe(868);
  expect(distanceAmount(10, 725)).toBe(73);
  expect(distanceAmount(1, 700)).toBe(7);
});

test("distances and rates in words", () => {
  expect(formatDistance(124, "mi")).toBe("12.4 miles");
  expect(formatDistance(10, "mi")).toBe("1 mile");
  expect(formatDistance(400, "km")).toBe("40 kilometers");
  expect(formatDistanceRate(700, "mi", "USD")).toBe("$0.70 a mile");
  expect(formatDistanceRate(725, "km", "EUR")).toBe("€0.725 a kilometer");
});
