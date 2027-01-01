/** Distances are kept in tenths, and a rate in tenths of a cent, because official rates have half cents. */

export type DistanceUnit = "mi" | "km";

export const UNIT_NAMES: Record<DistanceUnit, { one: string; many: string }> = {
  mi: { one: "mile", many: "miles" },
  km: { one: "kilometer", many: "kilometers" },
};

/** "12", "12.4". Null when it isn't a distance, or is none. */
export function parseDistance(text: string): number | null {
  const cleaned = text.trim().replace(/,/g, "");
  if (!/^\d{1,5}(\.\d)?$/.test(cleaned)) return null;
  return Math.round(Number(cleaned) * 10) || null;
}

/** "0.70", "$0.725". Null when it isn't a rate, or is nothing. */
export function parseDistanceRate(text: string): number | null {
  const cleaned = text.trim().replace(/^\$/, "");
  if (!/^\d{0,2}(\.\d{1,3})?$/.test(cleaned) || !/\d/.test(cleaned)) return null;
  return Math.round(Number(cleaned) * 1000) || null;
}

/** What the distance comes to, in cents. The database works out the same sum. */
export const distanceAmount = (tenths: number, rate: number): number => Math.round((tenths * rate) / 100);

export const formatDistance = (tenths: number, unit: DistanceUnit): string =>
  `${(tenths / 10).toLocaleString("en-US")} ${tenths === 10 ? UNIT_NAMES[unit].one : UNIT_NAMES[unit].many}`;

/** A rate as it is typed, with the third decimal only when it has one. */
export const typedDistanceRate = (rate: number | null): string =>
  rate === null ? "" : (rate / 1000).toFixed(rate % 10 ? 3 : 2);

/** "$0.70 a mile" */
export function formatDistanceRate(rate: number, unit: DistanceUnit, currency: string): string {
  const each = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 3,
  }).format(rate / 1000);
  return `${each} a ${UNIT_NAMES[unit].one}`;
}
