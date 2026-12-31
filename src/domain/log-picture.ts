import { addDays, daysBetween, weekStart } from "./time";

/** What one client's time came to in one week. */
export type WeekShare = {
  monday: string;
  clientId: string;
  clientName: string;
  color: string;
  minutes: number;
  cents: number;
};

export type PictureWeek = { monday: string; shares: WeekShare[] };

const WEEKS = 13;
export const PICTURE_DAYS = WEEKS * 7;

/** The first Monday of the picture. It ends this week, or earlier when the days asked for do. */
export function pictureStart(lastDay: string | null, today: string): string {
  const start = addDays(weekStart(today), -7 * (WEEKS - 1));
  return lastDay && lastDay < start ? addDays(weekStart(lastDay), -7 * (WEEKS - 1)) : start;
}

/** Thirteen weeks, each with its clients in the same order all the way across. */
export function pictureWeeks(shares: WeekShare[], start: string): PictureWeek[] {
  const all = new Map<string, number>();
  for (const { clientId, minutes } of shares) all.set(clientId, (all.get(clientId) ?? 0) + minutes);
  const order = [...all].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([id]) => id);
  return Array.from({ length: WEEKS }, (_, i) => {
    const monday = addDays(start, i * 7);
    const mine = shares.filter((share) => share.monday === monday);
    return { monday, shares: mine.sort((a, b) => order.indexOf(a.clientId) - order.indexOf(b.clientId)) };
  });
}

/** The first and last chosen day, counted from the picture's first. */
export type Chosen = { first: number; last: number };

/** Where the days asked for lie on the picture, or null when none of them are on it. */
export function chosenOn({ from, to }: { from: string | null; to: string | null }, start: string): Chosen | null {
  const first = from ? daysBetween(start, from) : 0;
  const last = to ? daysBetween(start, to) : PICTURE_DAYS - 1;
  if (first >= PICTURE_DAYS || last < 0) return null;
  return { first: Math.max(0, first), last: Math.min(PICTURE_DAYS - 1, last) };
}

/**
 * The days a choice on the picture means. The picture's end is "until now", so the view keeps up
 * as time is logged.
 */
export function daysOfChoice(
  { first, last }: Chosen,
  start: string,
  today: string,
): { from: string; to: string | null } {
  const to = addDays(start, last);
  return { from: addDays(start, first), to: to >= today ? null : to };
}

/** Two days in either order, widened to whole weeks where a day is too narrow to point at. */
export function choiceBetween(a: number, b: number, byWeek: boolean): Chosen {
  const [first, last] = a < b ? [a, b] : [b, a];
  return byWeek ? { first: first - (first % 7), last: last - (last % 7) + 6 } : { first, last };
}
