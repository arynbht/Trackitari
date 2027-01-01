/** A credit takes money off an invoice that was sent. It carries its share of the invoice's tax. */

export const taxOn = (cents: number, basisPoints: number): number => Math.round((cents * basisPoints) / 10_000);

export type Left = {
  /** What hasn't been credited yet, before tax. */
  netCents: number;
  /** The same with tax. */
  totalCents: number;
};

export type CreditParts = { netCents: number; taxCents: number; totalCents: number };

/**
 * How a credit of `netCents` before tax is made up. Tax is rounded on each credit, so several can miss
 * the invoice's own tax by a cent. The one that takes the last of it takes what is left of the tax too,
 * because an invoice credited in full must not go on owing a cent. The database does the same sum.
 */
export function creditParts(left: Left, basisPoints: number, netCents: number): CreditParts {
  const net = Math.min(netCents, left.netCents);
  const taxLeft = left.totalCents - left.netCents;
  const tax = net === left.netCents ? taxLeft : Math.min(taxOn(net, basisPoints), taxLeft);
  return { netCents: net, taxCents: tax, totalCents: net + tax };
}
