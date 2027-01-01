/** Turns the cells of a file of hours into time, or says what is wrong with a row. */
import { z } from "zod";
import { cellOf, guessFrom, type ColumnsOf } from "./columns";
import { rateReader, type FileRate } from "./file-rate";
import { readLength } from "./length";

/** The headings each field goes by in a spreadsheet and in other time trackers, the one to prefer first. */
const HEADINGS = {
  date: ["date", "start date", "day"],
  client: ["client", "client name", "customer"],
  project: ["project", "project name"],
  note: ["description", "notes", "note", "task", "task name"],
  length: ["duration (h)", "duration", "hours", "duration (decimal)", "time", "time (h)", "time (decimal)"],
  start: ["start time", "start", "started at"],
  end: ["end time", "stop time", "end", "stop"],
  billable: ["billable", "billable?"],
  billed: ["invoiced?", "invoiced", "billed"],
  rate: ["billable rate", "hourly rate", "rate"],
  amount: ["billable amount", "amount"],
  currency: ["currency"],
};

export type Field = keyof typeof HEADINGS;
export type Columns = ColumnsOf<Field>;

export type GoodRow = {
  line: number;
  date: string;
  client: string;
  project: string;
  note: string;
  minutes: number;
  /** Minutes after midnight, or null when the file gives no start. */
  start: number | null;
  billable: boolean;
  /** The file itself says it was billed. */
  billed: boolean;
} & FileRate;

export type ReadRow = GoodRow | { line: number; problems: string[] };

const MONTHS = "january february march april may june july august september october november december".split(" ");

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const SLASH_DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
const DOT_DATE = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/;
const NAMED_DATE = /^([a-z]{3,})\.? (\d{1,2}),? (\d{4})$/i;
const TIME = /^(\d{1,2})(?::([0-5]\d)(?::[0-5]\d)?)?\s*(am|pm)?$/i;

/** Before this, local clock times can't be worked out. */
const EARLIEST = "1970-01-01";
const LONGEST_NOTE = 2000;
const LONGEST_NAME = 160;

/** "Billable Rate (USD)" is the rate, whatever the currency is. */
const withoutCurrency = (heading: string) => heading.replace(/(rate|amount)\s*\([^)]*\)\s*$/i, "$1");

export const guessColumns = (header: string[]): Columns => guessFrom(HEADINGS, header.map(withoutCurrency));

/** What has to be known before any row can be read, or null when it is. */
export function missingColumns(columns: Columns): string | null {
  if (columns.date === undefined) return "Choose which column has the date.";
  if (columns.client === undefined && columns.project === undefined) {
    return "Choose which column has the client, or the project.";
  }
  const timed = columns.length !== undefined || (columns.start !== undefined && columns.end !== undefined);
  return timed ? null : "Choose which column has the time it took, or the start and the end.";
}

/** The year, month and day as written, whether or not there is such a day. */
function dateParts(text: string, dayFirst: boolean): [string, string | number, string] | null {
  const iso = ISO_DATE.exec(text);
  if (iso) return [iso[1]!, iso[2]!, iso[3]!];
  const dots = DOT_DATE.exec(text);
  if (dots) return [dots[3]!, dots[2]!, dots[1]!];
  const slash = SLASH_DATE.exec(text);
  if (slash) return dayFirst ? [slash[3]!, slash[2]!, slash[1]!] : [slash[3]!, slash[1]!, slash[2]!];
  const named = NAMED_DATE.exec(text);
  if (!named) return null;
  const month = MONTHS.findIndex((name) => name.startsWith(named[1]!.toLowerCase()));
  return [named[3]!, month + 1, named[2]!];
}

/** "2026-12-09", or null when the text isn't a real day. */
function readDate(text: string, dayFirst: boolean): string | null {
  const parts = dateParts(text, dayFirst);
  if (!parts) return null;
  const [year, month, day] = parts;
  const date = `${year}-${String(month).padStart(2, "0")}-${day.padStart(2, "0")}`;
  return z.iso.date().safeParse(date).success ? date : null;
}

/** Minutes after midnight. A bare number such as "9" isn't a time, and no am or pm means a 24 hour clock. */
function readTime(text: string): number | null {
  const [, hourText, minuteText, half] = TIME.exec(text) ?? [];
  if (hourText === undefined || (minuteText === undefined && !half)) return null;
  const hour = Number(hourText);
  const minute = Number(minuteText ?? 0);
  if (!half) return hour <= 23 ? hour * 60 + minute : null;
  if (hour < 1 || hour > 12) return null;
  return ((hour % 12) + (half.toLowerCase() === "pm" ? 12 : 0)) * 60 + minute;
}

function dateOf(text: string, dayFirst: boolean, problems: string[]): string {
  const date = readDate(text, dayFirst);
  if (!text) problems.push("There's no date");
  else if (!date) problems.push(`“${text}” isn't a date`);
  else if (date < EARLIEST) problems.push(`“${text}” is before 1970`);
  return date ?? "";
}

function timeOf(text: string, problems: string[]): number | null {
  const time = readTime(text);
  if (text && time === null) problems.push(`“${text}” isn't a time`);
  return time;
}

function writtenLength(text: string, problems: string[]): number {
  const minutes = readLength(text);
  if (minutes === null) problems.push(`“${text}” isn't a length of time`);
  else if (minutes === 0) problems.push(`“${text}” is no time at all`);
  else if (minutes > 24 * 60) problems.push(`“${text}” is longer than a day`);
  return minutes ?? 0;
}

/** The length as written, or else the time from the start to the end. */
function timesOf(record: string[], columns: Columns, problems: string[]) {
  const length = cellOf(record, columns, "length");
  const from = cellOf(record, columns, "start");
  const to = cellOf(record, columns, "end");
  const written = length ? writtenLength(length, problems) : null;
  const start = timeOf(from, problems);
  const end = timeOf(to, problems);
  if (written !== null) return { minutes: written, start };
  if (!from || !to) problems.push("There's no length, and no start and end");
  else if (start !== null && end !== null && end <= start) {
    problems.push(`The end, “${to}”, isn't after the start, “${from}”`);
  }
  return { minutes: (end ?? 0) - (start ?? 0), start };
}

/** Other trackers allow time with a project and no client. Then the project's name stands for both. */
function namesOf(record: string[], columns: Columns, problems: string[]) {
  const project = cellOf(record, columns, "project");
  const client = cellOf(record, columns, "client") || project;
  if (!client) problems.push("There's no client and no project");
  if (client.length > LONGEST_NAME || project.length > LONGEST_NAME) {
    problems.push("A client or project name is longer than 160 characters");
  }
  return { client, project: project || "General" };
}

const saysNo = (text: string) => /^(no|n|false|0|non-billable)$/i.test(text);
const saysYes = (text: string) => /^(yes|y|true|1)$/i.test(text);

type Reading = { columns: Columns; dayFirst: boolean; rateOf: ReturnType<typeof rateReader> };

function readRow(record: string[], line: number, { columns, dayFirst, rateOf }: Reading): ReadRow {
  const problems: string[] = [];
  const date = dateOf(cellOf(record, columns, "date"), dayFirst, problems);
  const names = namesOf(record, columns, problems);
  const { minutes, start } = timesOf(record, columns, problems);
  const note = cellOf(record, columns, "note");
  if (note.length > LONGEST_NOTE) problems.push("The note is longer than 2,000 characters");
  const billable = !saysNo(cellOf(record, columns, "billable"));
  const billed = saysYes(cellOf(record, columns, "billed"));
  const rate = billable ? rateOf(record, minutes, problems) : { rateCents: null, currency: null };
  if (problems.length) return { line, problems };
  return { line, date, ...names, note, minutes, start, billable, billed, ...rate };
}

/** `cells` is the whole file, headings first, so `line` is the row number a spreadsheet shows. */
export function readRows(cells: string[][], columns: Columns, { dayFirst }: { dayFirst: boolean }): ReadRow[] {
  const reading = { columns, dayFirst, rateOf: rateReader(cells, columns) };
  return cells.flatMap((record, index) => {
    const empty = record.every((cell) => !cell.trim());
    return index === 0 || empty ? [] : [readRow(record, index + 1, reading)];
  });
}

/**
 * What each row is known by, from the words in the file and not from what the person matched them to,
 * so it is the same the next time. The second of two rows alike is counted as the second.
 */
export function rowKeys(rows: GoodRow[]): string[] {
  const seen = new Map<string, number>();
  return rows.map(({ date, client, project, note, minutes, start }) => {
    const words = JSON.stringify([date, client.toLowerCase(), project.toLowerCase(), note, minutes, start]);
    const before = seen.get(words) ?? 0;
    seen.set(words, before + 1);
    return `${words}#${before + 1}`;
  });
}

/** Whether 01/02/2026 in this file is 1 February. "ask" when the file can't settle it. */
export function needsDayFirst(cells: string[][], columns: Columns): "yes" | "no" | "ask" {
  const dates = cells
    .slice(1)
    .map((record) => cellOf(record, columns, "date"))
    .filter((text) => SLASH_DATE.test(text));
  const readsOnly = (dayFirst: boolean) =>
    dates.some((text) => readDate(text, dayFirst) !== null && readDate(text, !dayFirst) === null);
  const dayOnly = readsOnly(true);
  if (dayOnly !== readsOnly(false)) return dayOnly ? "yes" : "no";
  const unsettled = dayOnly || dates.some((text) => readDate(text, true) !== null);
  return unsettled ? "ask" : "no";
}
