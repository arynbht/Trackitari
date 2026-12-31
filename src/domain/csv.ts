/** Reads the text of a CSV file, or one separated by semicolons or tabs, into rows of cells. */

const DELIMITERS = [",", ";", "\t"];

/** The one the first line uses most, outside quotes. A comma when it uses none. */
function delimiterOf(text: string): string {
  const [first = ""] = text.replace(/"[^"]*"/g, "").split(/[\r\n]/, 1);
  const count = (delimiter: string) => first.split(delimiter).length;
  return DELIMITERS.reduce((best, delimiter) => (count(delimiter) > count(best) ? delimiter : best));
}

/** Throws on a quote that isn't closed properly, rather than run the rows after it together. */
export function parseCsv(text: string): string[][] {
  const body = text.replace(/^\uFEFF/, "");
  const delimiter = delimiterOf(body);
  const cell = new RegExp(`"([^"]*(?:""[^"]*)*)"(?=${delimiter}|[\r\n]|$)|(?!")([^${delimiter}\r\n]*)`, "y");
  const rows: string[][] = [];
  let row: string[] = [];
  let at = 0;
  while (at < body.length || row.length) {
    cell.lastIndex = at;
    const match = cell.exec(body);
    if (!match) throw new Error(`The quote that opens on line ${rows.length + 1} isn't closed properly`);
    const [, quoted, plain = ""] = match;
    row.push(quoted?.replaceAll('""', '"') ?? plain);
    const end = cell.lastIndex;
    if (body[end] === delimiter) {
      at = end + 1;
    } else {
      at = end + (body.startsWith("\r\n", end) ? 2 : 1);
      rows.push(row);
      row = [];
    }
  }
  return rows;
}

export type Cell = string | number | null;

/** A plain amount, which may start with a minus. */
const NUMBER = /^-?\d+(\.\d+)?$/;

/**
 * Writes rows a spreadsheet or an accounting program can open. Words that a spreadsheet would run as
 * a formula get a quote in front, because a client's name or a note can say anything.
 */
export function writeCsv(rows: Cell[][]): string {
  const cell = (value: Cell) => {
    const text = String(value ?? "");
    const safe = !NUMBER.test(text) && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return /[",;\t\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  // The mark at the start tells Excel the letters are UTF-8.
  return `\uFEFF${rows.map((row) => `${row.map(cell).join(",")}\r\n`).join("")}`;
}

/** Cents as a plain number with two decimals, such as -1250.50. No sign for the currency and no commas. */
export const plainAmount = (cents: number): string =>
  `${cents < 0 ? "-" : ""}${Math.floor(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, "0")}`;
