/** Reads and writes CSV files. One separated by semicolons or tabs can be read too. */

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

/** Words as a cell. A spreadsheet runs a cell that starts like a formula, so such a cell is marked as text. */
export function csvText(text: string): string {
  const safe = /^[=+\-@\t\r\n]/.test(text) ? `'${text}` : text;
  return /[",;\t\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** Rows of finished cells as a file. The mark at the start tells Excel the letters are UTF-8. */
export const joinCsv = (rows: string[][]): string => `\uFEFF${rows.map((row) => `${row.join(",")}\r\n`).join("")}`;

export const writeCsv = (rows: string[][]): string => joinCsv(rows.map((row) => row.map(csvText)));

/** Cents as a plain number with two decimals, such as -1250.50. No sign for the currency and no commas. */
export const plainAmount = (cents: number): string =>
  `${cents < 0 ? "-" : ""}${Math.floor(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, "0")}`;
