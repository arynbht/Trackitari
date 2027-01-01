import { addDays, daysBetween, formatDate, localDate } from "./time";

/** `at` is in milliseconds since 1970. */
type Copy = { at: number };

export type DayBar<C> = { date: string; last: C | null };

const DAYS_SHOWN = 14;

/** The last 14 days, the oldest first, each with the last copy made on it. */
export function dayBars<C extends Copy>(copies: C[], today: string, timezone: string): DayBar<C>[] {
  const newestFirst = [...copies].sort((a, b) => b.at - a.at);
  return Array.from({ length: DAYS_SHOWN }, (_, i) => {
    const date = addDays(today, i + 1 - DAYS_SHOWN);
    const last = newestFirst.find((copy) => localDate(new Date(copy.at), timezone) === date);
    return { date, last: last ?? null };
  });
}

export const daysSince = (at: number, today: string, timezone: string): number =>
  daysBetween(localDate(new Date(at), timezone), today);

/** "today", "yesterday", "Friday" within the week, and the date before that. */
export function copyDay(at: number, today: string, timezone: string): string {
  const date = localDate(new Date(at), timezone);
  const ago = daysBetween(date, today);
  if (ago === 0) return "today";
  if (ago === 1) return "yesterday";
  if (ago > 1 && ago < 7) return formatDate(date, "long").split(",")[0]!;
  return formatDate(date, date.slice(0, 4) === today.slice(0, 4) ? "short" : "full");
}
