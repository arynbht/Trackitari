/** Turns the cells of a spreadsheet of hours into time, or says what is wrong with a row. */

import { z } from "zod";

/** The headings each field goes by, the one to prefer first. */
const HEADINGS = {
  date: ["date"],
  client: ["client"],
  project: ["project"],
  note: ["description", "note", "notes", "task"],
  length: ["hours", "duration"],
  start: ["start", "start time"],
  end: ["end", "end time"],
};

export type Field = keyof typeof HEADINGS;

/** The position of each field's column. A field the file doesn't have is left out. */
export type Columns = Partial<Record<Field, number>>;

export type ReadRow =
  | {
      line: number;
      date: string;
      client: string;
      project: string;
      note: string;
      minutes: number;
      /** Minutes after midnight, or null when the file gives no start. */
      start: number | null;
    }
  | { line: number; problems: string[] };

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const SLASH_DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
const NAMED_DATE = /^([a-z]{3,})\.? (\d{1,2}),? (\d{4})$/i;
const CLOCK_LENGTH = /^(\d+):([0-5]\d)$/;
const HOURS_LENGTH = /^(\d*\.?\d+)$/;
const UNIT_LENGTH = /^(?:(\d*\.?\d+)\s*h)?\s*(?:(\d+)\s*m)?$/i;
const TIME = /^(\d{1,2})(?::([0-5]\d)(?::[0-5]\d)?)?\s*(am|pm)?$/i;

/** Before this, local clock times can't be worked out. */
const EARLIEST = "1970-01-01";
const LONGEST_NOTE = 2000;

export function guessColumns(header: string[]): Columns {
  const headings = header.map((heading) => heading.trim().toLowerCase());
  const columns: Columns = {};
  for (const [field, names] of Object.entries(HEADINGS) as [Field, string[]][]) {
    const name = names.find((n) => headings.includes(n));
    if (name) columns[field] = headings.indexOf(name);
  }
  return columns;
}

const cellOf = (record: string[], columns: Columns, field: Field): string => record[columns[field] ?? -1]?.trim() ?? "";

/** The year, month and day as written, whether or not there is such a day. */
function dateParts(text: string, dayFirst: boolean): [string, string | number, string] | null {
  const iso = ISO_DATE.exec(text);
  if (iso) return [iso[1]!, iso[2]!, iso[3]!];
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

function readLength(text: string): number | null {
  const clock = CLOCK_LENGTH.exec(text);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const decimal = HOURS_LENGTH.exec(text);
  if (decimal) return Math.round(Number(decimal[1]) * 60);
  const [, hours, minutes] = UNIT_LENGTH.exec(text) ?? [];
  if (hours === undefined && minutes === undefined) return null;
  return Math.round(Number(hours ?? 0) * 60) + Number(minutes ?? 0);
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

function readRow(record: string[], columns: Columns, line: number, dayFirst: boolean): ReadRow {
  const problems: string[] = [];
  const date = dateOf(cellOf(record, columns, "date"), dayFirst, problems);
  const { minutes, start } = timesOf(record, columns, problems);
  const note = cellOf(record, columns, "note");
  if (note.length > LONGEST_NOTE) problems.push("The note is longer than 2,000 characters");
  if (problems.length) return { line, problems };
  const client = cellOf(record, columns, "client");
  const project = cellOf(record, columns, "project");
  return { line, date, client, project, note, minutes, start };
}

/** `cells` is the whole file, headings first, so `line` is the row number a spreadsheet shows. */
export function readRows(cells: string[][], columns: Columns, { dayFirst }: { dayFirst: boolean }): ReadRow[] {
  return cells.flatMap((record, index) => {
    const empty = record.every((cell) => !cell.trim());
    return index === 0 || empty ? [] : [readRow(record, columns, index + 1, dayFirst)];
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
