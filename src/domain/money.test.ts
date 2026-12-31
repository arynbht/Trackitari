import { expect, test } from "vitest";
import { formatMoney, hourlyAmount, parseMoney } from "./money";

test("cents show only when there are some", () => {
  expect(formatMoney(47100)).toBe("$471");
  expect(formatMoney(14850)).toBe("$148.50");
  expect(formatMoney(-2000)).toBe("-$20");
});

test("an hourly amount rounds to the nearest cent", () => {
  expect(hourlyAmount(41, 12000)).toBe(8200);
  expect(hourlyAmount(1, 9500)).toBe(158);
});

test("typed amounts become cents without going through a fraction", () => {
  expect(parseMoney("$1,250.10")).toBe(125010);
  expect(parseMoney("95.5")).toBe(9550);
  expect(parseMoney("0.29")).toBe(29);
  expect(parseMoney("1.234")).toBeNull();
  expect(parseMoney("about 5")).toBeNull();
});
