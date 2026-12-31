import { z } from "zod";
import { PERIODS, periodFrom, type PeriodName } from "./period";
import { addDays, formatDate, formatMinutes, weekStart } from "./time";

/** Which of the time to show, whoever and whatever it was for. */
export const SHOWS = ["unbilled", "waiting", "billed", "typed", "billable", "unbillable"] as const;
export type Show = (typeof SHOWS)[number];

const SPANS = ["recent", ...PERIODS, "all"] as const;
/** Days with a name, which move on as time passes. */
export type Span = "recent" | PeriodName | "all";

/** What the time log is showing. The address holds all of it, and so does a saved view. */
export type LogView = {
  client: string | null;
  project: string | null;
  task: string | null;
  person: string | null;
  show: Show | null;
  find: string;
  /** Null when the days were chosen one by one. */
  span: Span | null;
  /** Null when there is no first or last day. */
  from: string | null;
  to: string | null;
};

const LONGEST_FIND = 80;
const uuid = z.uuid().nullable().catch(null);
const day = z.iso
  .date()
  .refine((date) => date >= "1970-01-01" && date < "2200-01-01")
  .nullable()
  .catch(null);

const address = z.object({
  client: uuid,
  project: uuid,
  task: uuid,
  person: uuid,
  show: z.enum(SHOWS).nullable().catch(null),
  days: z.enum(SPANS).nullable().catch(null),
  from: day,
  to: day,
  // The database can't hold the characters nobody can type.
  find: z
    .string()
    .transform((text) =>
      text
        .replace(/\p{Cc}/gu, " ")
        .trim()
        .slice(0, LONGEST_FIND)
        .toWellFormed(),
    )
    .catch(""),
});

const isNarrowed = ({ client, project, task, person, show, find }: Omit<LogView, "span" | "from" | "to">) =>
  Boolean(client ?? project ?? task ?? person ?? show) || find !== "";

function daysOf(span: Span, today: string): { from: string | null; to: string | null } {
  if (span === "all") return { from: null, to: null };
  if (span === "recent") return { from: addDays(weekStart(today), -7), to: null };
  return periodFrom(span, today);
}

/**
 * Reads an address. A value that makes no sense is left out. With no days named, the log starts
 * last Monday, or shows every day when something else says what to look for.
 */
export function readView(params: unknown, today: string, canManage: boolean): LogView {
  const { days, from, to, ...asked } = address.parse(params);
  if (!canManage) {
    asked.person = null;
    if (asked.show === "billed" || asked.show === "unbilled") asked.show = null;
  }
  if (from ?? to) {
    const backwards = from !== null && to !== null && from > to;
    return { ...asked, span: null, from: backwards ? to : from, to: backwards ? from : to };
  }
  const span = days ?? usualSpan(asked);
  return { ...asked, span, ...daysOf(span, today) };
}

const usualSpan = (view: Parameters<typeof isNarrowed>[0]): Span => (isNarrowed(view) ? "all" : "recent");

/** The address of a view, without what an empty address would mean anyway. */
export function writeView(view: LogView): string {
  const query = new URLSearchParams();
  for (const key of ["client", "project", "task", "person", "show", "find"] as const) {
    if (view[key]) query.set(key, view[key]);
  }
  if (view.span === null) {
    if (view.from) query.set("from", view.from);
    if (view.to) query.set("to", view.to);
  } else if (view.span !== usualSpan(view)) {
    query.set("days", view.span);
  }
  return query.toString();
}

export const SPAN_NAMES: Record<Span, string> = {
  recent: "Last week and this week",
  "this-week": "This week",
  "last-week": "Last week",
  "this-month": "This month",
  "last-month": "Last month",
  "this-quarter": "This quarter",
  "this-year": "This year",
  all: "Every day",
};

const inYear = (date: string, today: string) =>
  formatDate(date, date.slice(0, 4) === today.slice(0, 4) ? "short" : "full");

/** The days of a view in a few words: "Nov 30 to Dec 9". */
export function daysName({ from, to }: Pick<LogView, "from" | "to">, today: string): string {
  if (from && from === to) return inYear(from, today);
  if (from && to) return `${inYear(from, today)} to ${inYear(to, today)}`;
  if (from) return `Since ${inYear(from, today)}`;
  return to ? `Up to ${inYear(to, today)}` : SPAN_NAMES.all;
}

const longDay = (date: string, today: string) =>
  date.slice(0, 4) === today.slice(0, 4) ? (formatDate(date, "long").split(", ")[1] ?? "") : formatDate(date, "full");

export function logHeadline(minutes: number, view: LogView, today: string): string {
  const { from, to } = view;
  const time = minutes ? formatMinutes(minutes) : isNarrowed(view) ? "Nothing matches" : "Nothing logged";
  if (!from && !to) return minutes ? `${time} in all.` : `${time}.`;
  if (from && from === to) return `${time} on ${longDay(from, today)}.`;
  if (from && (!to || to >= today)) return `${time} since ${longDay(from, today)}.`;
  if (from && to) return `${time} from ${longDay(from, today)} to ${longDay(to, today)}.`;
  return `${time} up to ${longDay(to ?? today, today)}.`;
}
