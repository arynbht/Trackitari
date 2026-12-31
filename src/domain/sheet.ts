import { csvText, writeCsv } from "./csv";
import { formatMoney } from "./money";
import { formatDate, formatMinutes } from "./time";

/** Text is words, hours are whole minutes, money is whole cents, and a share is a whole percent. */
type Kind = "text" | "date" | "hours" | "money" | "share";

type Column = { name: string; kind: Kind };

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

type Section = {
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
  /** Two dates for the name of the file, or one. */
  days: string[];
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
export function sayCell(cell: Cell | undefined, kind: Kind, currency: string): string {
  if (cell === null || cell === undefined) return "";
  if (typeof cell === "string") return kind === "date" && isDay(cell) ? formatDate(cell) : cell;
  if (kind === "hours") return formatMinutes(cell);
  if (kind === "money") return formatMoney(cell, currency);
  return kind === "share" ? `${cell}%` : String(cell);
}

const plain = (cell: Cell | undefined, kind: Kind): string => {
  if (cell === null || cell === undefined) return "";
  if (typeof cell === "string") return csvText(cell);
  if (kind === "hours") return formatMinutes(cell);
  return kind === "money" ? (cell / 100).toFixed(2) : String(cell);
};

const UNITS: Partial<Record<Kind, (currency: string) => string>> = {
  money: (currency) => ` (${currency})`,
  share: () => " (%)",
};

/** One line for each row, in plain numbers. Totals are left out, because a spreadsheet would add them in. */
export function sheetCsv({ groups, columns, sections, currency }: Sheet): string {
  const names = columns.map(({ name, kind }) => `${name}${UNITS[kind]?.(currency) ?? ""}`);
  const rows = sections.flatMap((section) =>
    section.rows.map((row) => [
      ...section.group.map(csvText),
      ...columns.map(({ kind }, i) => plain(row.cells[i], kind)),
    ]),
  );
  return writeCsv([[...groups, ...names].map(csvText), ...rows]);
}

/** Adds up a column. Null when no row has a figure for it. */
export function sumOf(rows: Row[], column: number): number | null {
  const figures = rows.map((row) => row.cells[column]).filter((cell) => typeof cell === "number");
  return figures.length ? figures.reduce((sum, cell) => sum + cell, 0) : null;
}

/** A whole percent. Null when there is nothing to take a share of. */
export const shareOf = (part: number, whole: number): number | null =>
  whole ? Math.round((part * 100) / whole) : null;
