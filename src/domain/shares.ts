/**
 * Splits whole cents by weight, so the parts add up to exactly the whole. The cents left over by
 * rounding go to whoever was rounded down the most. With no weight at all there is nobody to split between.
 */
export function shareOut(cents: number, weights: number[]): number[] {
  const all = weights.reduce((sum, weight) => sum + weight, 0);
  if (!all) return weights.map(() => 0);
  if (cents === all) return [...weights];
  const exact = weights.map((weight) => (cents * weight) / all);
  const shares = exact.map(Math.floor);
  let left = cents - shares.reduce((sum, share) => sum + share, 0);
  const order = exact.map((value, i) => ({ i, over: value - Math.floor(value) })).sort((a, b) => b.over - a.over);
  for (const { i } of order) {
    if (left <= 0) break;
    shares[i] = (shares[i] ?? 0) + 1;
    left -= 1;
  }
  return shares;
}
