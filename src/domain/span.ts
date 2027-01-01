import { z } from "zod";
import { PERIODS, periodFrom, type Period, type PeriodName } from "./period";
import { daysBetween, formatDate } from "./time";

/** The time a report is about: a period with a name, or two days someone chose. */
export type Span = Period & { period: PeriodName | "chosen" };

export const PERIOD_LABELS: Record<PeriodName, string> = {
  "this-week": "This week",
  "last-week": "Last week",
  "this-month": "This month",
  "last-month": "Last month",
  "this-quarter": "This quarter",
  "last-quarter": "Last quarter",
  "this-year": "This year",
  "last-year": "Last year",
};

/** Long enough for three years, and short enough to draw. */
const MOST_DAYS = 3 * 366;

const chosen = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine(({ from, to }) => from >= "1970-01-01" && from <= to && daysBetween(from, to) <= MOST_DAYS);

/** What the address asks for. Two days that make sense win; anything else is a named period. */
export function spanFrom(params: unknown, today: string): Span {
  const days = chosen.safeParse(params);
  if (days.success) return { period: "chosen", from: days.data.from, to: days.data.to };
  const { period } = z.object({ period: z.enum(PERIODS).catch("this-month") }).parse(params);
  return { period, ...periodFrom(period, today) };
}

/** As part of a sentence: "this month", or "from Nov 3 to Nov 9". */
export function saySpan({ period, from, to }: Span): string {
  if (period !== "chosen") return PERIOD_LABELS[period].toLowerCase();
  const style = from.slice(0, 4) === to.slice(0, 4) ? "short" : "full";
  return from === to ? `on ${formatDate(from)}` : `from ${formatDate(from, style)} to ${formatDate(to, style)}`;
}

/** With both dates and the year, for a paper that is read long after. */
export const spanOnPaper = ({ from, to }: Period): string =>
  from === to ? formatDate(from, "full") : `${formatDate(from, "full")} to ${formatDate(to, "full")}`;

/** The part of an address that brings the same time back. */
export const spanQuery = ({ period, from, to }: Span): string =>
  period === "chosen" ? `from=${from}&to=${to}` : `period=${period}`;
