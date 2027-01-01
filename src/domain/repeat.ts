import { addDays } from "./time";

export const EVERY = ["week", "month", "quarter", "year"] as const;
export type Every = (typeof EVERY)[number];

/** Months between two bills. A week is counted in days instead. */
const MONTHS = { month: 1, quarter: 3, year: 12 } as const;

/** The last day of the month that every month has. */
export const LAST_DAY = 28;

const dayOf = (date: string) => Number(date.slice(8));

function monthsAfter(date: string, months: number): string {
  const day = dayOf(date);
  // A later day would run into the next month in February.
  if (day > LAST_DAY) throw new RangeError(`Not every month has day ${day}`);
  const from = new Date(`${date}T00:00:00Z`);
  return new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + months, day)).toISOString().slice(0, 10);
}

/** The bill after the one on `date`. Every bill but a weekly one falls on a day from 1 to 28. */
export const nextAfter = (date: string, every: Every): string =>
  every === "week" ? addDays(date, 7) : monthsAfter(date, MONTHS[every]);

/** The same bill, moved on until it is on `today` or later. */
export function onOrAfter(date: string, every: Every, today: string): string {
  let next = date;
  while (next < today) next = nextAfter(next, every);
  return next;
}

/** `date` moved to another day of its own month. */
export const onDayOf = (date: string, day: number): string => date.slice(0, 8) + String(day).padStart(2, "0");

const name = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options }).format(new Date(`${date}T00:00:00Z`));

const month = (date: string) => name(date, { month: "long", year: "numeric" });

/** 1 is "1st", 12 is "12th", 22 is "22nd". */
export function ordinal(day: number): string {
  const suffix = day > 10 && day < 14 ? "th" : (["th", "st", "nd", "rd"][day % 10] ?? "th");
  return `${day}${suffix}`;
}

/** What a bill is for, in words: "January 2027", "week of January 4, 2027", "January 2027 to March 2027". */
export function covers(date: string, every: Every): string {
  if (every === "week") return `week of ${name(date, { month: "long", day: "numeric", year: "numeric" })}`;
  if (every === "month") return month(date);
  const last = monthsAfter(onDayOf(date, 1), MONTHS[every] - 1);
  return `${month(date)} to ${month(last)}`;
}

/** What an amount that repeats comes to in an average month, in cents and not rounded. */
export const aMonthOf = (cents: number, every: Every): number =>
  every === "week" ? (cents * 365.25) / 7 / 12 : cents / MONTHS[every];
