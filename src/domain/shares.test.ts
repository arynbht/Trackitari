import { expect, test } from "vitest";
import { shareOut } from "./shares";

test.each([
  [10000, [1, 1, 1], [3334, 3333, 3333]],
  [10000, [60, 120], [3333, 6667]],
  [1, [1, 1], [1, 0]],
  [-10000, [1, 1, 1], [-3333, -3333, -3334]],
  [500, [0, 5], [0, 500]],
  [500, [0, 0], [0, 0]],
  [500, [], []],
  [450, [600, -100], [540, -90]],
  [500, [600, -100], [600, -100]],
])("%d cents split by %j", (cents, weights, parts) => {
  const shares = shareOut(cents, weights);
  expect([...shares].sort((a, b) => b - a)).toEqual([...parts].sort((a, b) => b - a));
  if (weights.some(Boolean)) expect(shares.reduce((sum, share) => sum + share, 0)).toBe(cents);
});
