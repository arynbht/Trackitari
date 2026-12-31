import { expect, test } from "vitest";
import { clockSpan } from "./clock-span";

test.each([
  [570, 105, "9:30 to 11:15 am"],
  [540, 60, "9 to 10 am"],
  [690, 90, "11:30 to 1 pm"],
  [1410, 60, "11:30 to 12:30 am"],
])("%d for %d minutes is %s", (start, minutes, said) => {
  expect(clockSpan(start, minutes)).toBe(said);
});
