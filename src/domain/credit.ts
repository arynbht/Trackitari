/** A credit takes money off an invoice that was sent. It carries its share of the invoice's tax. */

export const taxOn = (cents: number, basisPoints: number): number => Math.round((cents * basisPoints) / 10_000);

export type Left = {
  /** What hasn't been credited yet, before tax. */
  netCents: number;
  /** The same with tax. */
  totalCents: number;
};

export type CreditParts = {
  netCents: number;
  /** Zero when the tax is a line of its own. */
  taxBasisPoints: number;
  taxLineCents: number;
  totalCents: number;
};

/**
 * How a credit of `netCents` before tax is made up. Tax is rounded on each credit, so several can miss
 * the invoice's own tax by a cent. The one that takes the last of it then gets its tax as a line,
 * because an invoice credited in full must not go on owing a cent.
 */
export function creditParts(left: Left, basisPoints: number, netCents: number): CreditParts {
  const net = Math.min(netCents, left.netCents, left.totalCents);
  const room = left.totalCents - net;
  const usual = taxOn(net, basisPoints);
  const tax = net === left.netCents ? room : Math.min(usual, room);
  const plain = tax === usual;
  return {
    netCents: net,
    taxBasisPoints: plain ? basisPoints : 0,
    taxLineCents: plain ? 0 : tax,
    totalCents: net + tax,
  };
}
