import { expect, test } from "vitest";
import { hoursProblem, parseHours } from "./hours";

test.each([
  ["1:30", 90],
  ["0:05", 5],
  ["1.5", 90],
  ["1,25", 75],
  [".5", 30],
  ["2", 120],
  ["90m", 90],
  ["45 min", 45],
  ["1h", 60],
  ["1h 30m", 90],
  ["1.5 hours", 90],
  [" 1:30 ", 90],
  ["0", 0],
])("%s is %d minutes", (text, minutes) => {
  expect(parseHours(text)).toBe(minutes);
});

test.each(["", "abc", "1:75", "1:3", "-1", "1:30:00", "1.5.5", ".", "m"])("%j isn't a length", (text) => {
  expect(hoursProblem(parseHours(text))).not.toBeNull();
});

test("90 on its own is too many hours, and says how to mean minutes", () => {
  expect(hoursProblem(parseHours("90"))).toMatch(/90m/);
  expect(hoursProblem(parseHours("24"))).toBeNull();
});
