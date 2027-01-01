import { csvText, joinCsv, plainAmount } from "./csv";
import { formatMoney } from "./money";
import { formatDate, formatMinutes } from "./time";

/** Text is words, hours are whole minutes, and money is whole cents. */
export type Kind = "text" | "date" | "hours" | "money" | "count";

export type Column = { name: string; kind: Kind };

/** Null is a figure nobody has given, which is not the same as zero. */
export type Cell = string | number | null;

export type Row = {
  key: string;
  cells: Cell[];
  /** The client's colour, when the row is about one. */
  color?: string;
  /** Where the row's first words lead. */
  href?: string;
};

export type Section = {
  /** What the rows have in common, one for each of the sheet's `groups`. An empty one is left unsaid. */
  group: string[];
  detail?: string;
  rows: Row[];
  total?: Cell[];
};

/** A report's figures. The page, the CSV and the PDF all show this, so they can't disagree. */
export type Sheet = {
  title: string;
  /** What is counted and how, in whole sentences. */
  about: string[];
  /** What the file is called, without its ending. */
  file: string;
  /** The first and last day it covers. Dates say their year when these are in two. */
  days: [from: string, to: string];
  currency: string;
  groups: string[];
  columns: Column[];
  sections: Section[];
  total?: Cell[];
};

export const hasRows = (sheet: Sheet): boolean => sheet.sections.some((section) => section.rows.length > 0);

/** The first cell of a total says "Total", even in a column of days. */
const isDay = (text: string) => /^\d{4}-\d\d-\d\d$/.test(text);

/** A figure as a person reads it. */
export function sayCell(
  cell: Cell | undefined,
  kind: Kind,
  { currency, days }: Pick<Sheet, "currency" | "days">,
): string {
  if (cell === null || cell === undefined) return "";
  if (typeof cell === "string") {
    const style = days[0].slice(0, 4) === days[1].slice(0, 4) ? "short" : "full";
    return kind === "date" && isDay(cell) ? formatDate(cell, style) : cell;
  }
  if (kind === "hours") return formatMinutes(cell);
  return kind === "money" ? formatMoney(cell, currency) : String(cell);
}

const plain = (cell: Cell | undefined, kind: Kind): string => {
  if (cell === null || cell === undefined) return "";
  if (typeof cell === "string") return csvText(cell);
  if (kind === "hours") return formatMinutes(cell);
  return kind === "money" ? plainAmount(cell) : String(cell);
};

/** One line for each row, in plain numbers. Totals are left out, because a spreadsheet would add them in. */
export function sheetCsv({ groups, columns, sections, currency }: Sheet): string {
  const names = columns.map(({ name, kind }) => (kind === "money" ? `${name} (${currency})` : name));
  const rows = sections.flatMap((section) =>
    section.rows.map((row) => [
      ...section.group.map(csvText),
      ...columns.map(({ kind }, i) => plain(row.cells[i], kind)),
    ]),
  );
  return joinCsv([[...groups, ...names].map(csvText), ...rows]);
}

/** Adds up a column. Null when no row has a figure for it. */
export function sumOf(rows: Row[], column: number): number | null {
  const figures = rows.map((row) => row.cells[column]).filter((cell) => typeof cell === "number");
  return figures.length ? figures.reduce((sum, cell) => sum + cell, 0) : null;
}

/** Words that stand at the left of their column. Everything else is a figure. */
export const isFigure = (kind: Kind): boolean => kind !== "text" && kind !== "date";
