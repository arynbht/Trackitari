/** Miles are kept in tenths, and a rate in tenths of a cent, because official rates have half cents. */

/** "12", "12.4". Null when it isn't miles, or is none. */
export function parseMiles(text: string): number | null {
  const cleaned = text.trim().replace(/,/g, "");
  if (!/^\d{1,5}(\.\d)?$/.test(cleaned)) return null;
  return Math.round(Number(cleaned) * 10) || null;
}

/** "0.70", "$0.725". Null when it isn't a rate, or is nothing. */
export function parseMileRate(text: string): number | null {
  const cleaned = text.trim().replace(/^\$/, "");
  if (!/^\d{0,2}(\.\d{1,3})?$/.test(cleaned) || !/\d/.test(cleaned)) return null;
  return Math.round(Number(cleaned) * 1000) || null;
}

/** What the miles come to, in cents. The database checks the same sum. */
export const mileageAmount = (milesTenths: number, rateTenths: number): number =>
  Math.round((milesTenths * rateTenths) / 100);

export const formatMiles = (milesTenths: number): string =>
  `${(milesTenths / 10).toLocaleString("en-US")} ${milesTenths === 10 ? "mile" : "miles"}`;

/** A rate as money, with the third decimal only when it has one. */
export const formatMileRate = (rateTenths: number, currency = "USD"): string =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 3,
  }).format(rateTenths / 1000);
