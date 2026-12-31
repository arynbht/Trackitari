/** A month is written as its first day, such as "2026-12-01". */

/** The month that is `count` months after the one a date is in. */
export function monthFrom(date: string, count: number): string {
  const [year = 0, month = 1] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 + count, 1)).toISOString().slice(0, 10);
}

const STYLES = { short: { month: "short" }, long: { month: "long", year: "numeric" } } as const;

/** "Dec", or "December 2026". */
export const formatMonth = (date: string, style: keyof typeof STYLES = "long"): string =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...STYLES[style] }).format(new Date(`${date}T00:00:00Z`));
