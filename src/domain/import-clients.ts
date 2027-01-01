/** Turns the cells of a file of clients into clients, or says what is wrong with a row. */
import { z } from "zod";
import { cellOf, guessFrom, type ColumnsOf } from "./columns";
import { decimalMark, readFileAmount, type DecimalMark } from "./file-amounts";

const HEADINGS = {
  name: ["client name", "client", "name", "company", "company name", "customer", "display name"],
  email: ["email", "client email", "e-mail", "email address"],
  address: ["address", "client address", "billing address", "street"],
  rate: ["rate", "hourly rate", "billable rate"],
};

export type ClientField = keyof typeof HEADINGS;
export type ClientColumns = ColumnsOf<ClientField>;

export type GoodClient = { line: number; name: string; email: string; address: string; rateCents: number | null };
export type ReadClient = GoodClient | { line: number; problems: string[] };

export const guessClientColumns = (header: string[]): ClientColumns => guessFrom(HEADINGS, header);

function readClient(record: string[], columns: ClientColumns, line: number, mark: DecimalMark): ReadClient {
  const name = cellOf(record, columns, "name");
  const email = cellOf(record, columns, "email");
  const address = cellOf(record, columns, "address");
  const rate = cellOf(record, columns, "rate");
  const rateCents = rate ? readFileAmount(rate, mark) : null;
  const problems: string[] = [];
  if (!name) problems.push("There's no name");
  if (name.length > 160) problems.push("The name is longer than 160 characters");
  if (email && !z.email().safeParse(email).success) problems.push(`“${email}” isn't an email address`);
  if (address.length > 2000) problems.push("The address is longer than 2,000 characters");
  if (rate && rateCents === null) problems.push(`“${rate}” isn't an hourly rate`);
  return problems.length ? { line, problems } : { line, name, email, address, rateCents };
}

/** `cells` is the whole file, headings first. A name that comes twice is a client once. */
export function readClients(cells: string[][], columns: ClientColumns): ReadClient[] {
  const seen = new Set<string>();
  const mark = decimalMark(cells.slice(1).map((record) => cellOf(record, columns, "rate")));
  return cells.flatMap((record, index): ReadClient[] => {
    if (index === 0 || record.every((cell) => !cell.trim())) return [];
    const row = readClient(record, columns, index + 1, mark);
    if ("problems" in row) return [row];
    const name = row.name.toLowerCase();
    if (seen.has(name)) return [{ line: row.line, problems: [`${row.name} is in the file already`] }];
    seen.add(name);
    return [row];
  });
}
