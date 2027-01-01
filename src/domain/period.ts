import { addDays, weekStart } from "./time";

export const PERIODS = [
  "this-week",
  "last-week",
  "this-month",
  "last-month",
  "this-quarter",
  "last-quarter",
  "this-year",
  "last-year",
] as const;

export type PeriodName = (typeof PERIODS)[number];

export type Period = { from: string; to: string };

function week(monday: string): Period {
  return { from: monday, to: addDays(monday, 6) };
}

/** Whole months, counted from January of `year`. A month before January is in the year before. */
function months(year: number, first: number, count: number): Period {
  const start = (month: number) => new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
  return { from: start(first), to: addDays(start(first + count), -1) };
}

/** The first and last day of a period, seen from `today`. Weeks start on Monday. */
export function periodFrom(name: PeriodName, today: string): Period {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7)) - 1;
  switch (name) {
    case "this-week":
      return week(weekStart(today));
    case "last-week":
      return week(addDays(weekStart(today), -7));
    case "this-month":
      return months(year, month, 1);
    case "last-month":
      return months(year, month - 1, 1);
    case "this-quarter":
      return months(year, month - (month % 3), 3);
    case "last-quarter":
      return months(year, month - (month % 3) - 3, 3);
    case "this-year":
      return months(year, 0, 12);
    case "last-year":
      return months(year - 1, 0, 12);
  }
}
