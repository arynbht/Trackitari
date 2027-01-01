import { parseCsv } from "@/domain/csv";
import { MOST_ROWS } from "@/data/imports";

const MOST_BYTES = 2_000_000;

/** A file's name and every cell in it, the headings first. */
export type Opened = { name: string; cells: string[][] };

/** Excel still saves some files the old Windows way, and a few trackers write two bytes a letter. */
function wordsIn(bytes: ArrayBuffer): string {
  const [first, second] = new Uint8Array(bytes);
  if (first === 0xff && second === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Throws what is wrong with the file, in words for the person. */
export async function openFile(file: File): Promise<Opened> {
  if (file.size > MOST_BYTES) {
    throw new Error("This file is too big to bring in at once. Split it into smaller files and bring in each one.");
  }
  const cells = parseCsv(wordsIn(await file.arrayBuffer()));
  const rows = cells.slice(1).filter((record) => record.some((cell) => cell.trim())).length;
  if (!rows) throw new Error("The file has no rows under its headings.");
  if (rows > MOST_ROWS) {
    throw new Error(`A file can bring in at most 5,000 rows, and this one has ${rows.toLocaleString("en-US")}.`);
  }
  return { name: file.name, cells };
}
