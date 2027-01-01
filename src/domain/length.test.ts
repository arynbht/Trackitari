import { expect, it } from "vitest";
import { readLength } from "./length";

it.each([
  ["1.5", 90],
  ["1,5", 90],
  ["1:30", 90],
  ["01:30:00", 90],
  ["1:30:31", 91],
  ["0:00:12", 1],
  ["90m", 90],
  ["1h 30m", 90],
  ["1h30m", 90],
  ["2 hours", 120],
  [".25", 15],
  ["40", 2400],
  ["0", 0],
])("reads %s", (text, minutes) => {
  expect(readLength(text)).toBe(minutes);
});

it.each(["soon", "1:75", "h", "-1", "", "1,500.5"])("says “%s” isn't a length", (text) => {
  expect(readLength(text)).toBeNull();
});
