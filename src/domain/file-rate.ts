/** The hourly rate a row of a file was worked at, from its rate or from what it came to. */
import { cellOf, type ColumnsOf } from "./columns";
import { currencyIn, decimalMark, readFileAmount } from "./file-amounts";
import { readSeconds } from "./length";

type PriceColumns = ColumnsOf<"rate" | "amount" | "currency" | "length">;

/** No rate when the file has none for the row, or zero. Then the project's own rate counts. */
export type FileRate = { rateCents: number | null; currency: string | null };

/** From a whole hundred down to a cent: people charge round rates. */
const ROUND = [10_000, 5_000, 2_500, 1_000, 500, 100, 50, 25, 10, 5];

/**
 * The roundest rate that comes to this amount over this time, as the amount itself was rounded to a cent.
 * Ten seconds for $0.28 was at $100 an hour, and not at $100.80.
 */
function rateOver(cents: number, seconds: number) {
  const exact = (cents * 3600) / seconds;
  const off = 1800 / seconds;
  const nearest = (step: number) => Math.round(exact / step) * step;
  const step = ROUND.find((one) => nearest(one) > 0 && Math.abs(nearest(one) - exact) <= off) ?? 1;
  return { step, rateCents: nearest(step) };
}

/** Over the time to the second, or over the minutes the app keeps if that gives a rounder rate. */
function rateFrom(cents: number, seconds: number, minutes: number): number {
  const exact = rateOver(cents, seconds);
  const kept = rateOver(cents, minutes * 60);
  return Math.max(1, kept.step > exact.step ? kept.rateCents : exact.rateCents);
}

/** Reads the rate of each row. The whole file is looked at first, for how it writes amounts. */
export function rateReader([header = [], ...records]: string[][], columns: PriceColumns) {
  const numbers = (["rate", "amount", "length"] as const).flatMap((field) =>
    records.map((record) => cellOf(record, columns, field)),
  );
  const mark = decimalMark(numbers);
  return (record: string[], minutes: number, problems: string[]): FileRate => {
    const read = (field: "rate" | "amount") => {
      const text = cellOf(record, columns, field);
      const cents = /\d/.test(text) ? readFileAmount(text, mark) : null;
      if (cents === null && !/^-?$/.test(text)) problems.push(`“${text}” isn't an amount`);
      return { field, text, cents };
    };
    const used = [read("rate"), read("amount")].find(({ cents }) => cents);
    if (!used?.cents) return { rateCents: null, currency: null };
    const seconds = readSeconds(cellOf(record, columns, "length")) || minutes * 60;
    const named = cellOf(record, columns, "currency");
    return {
      rateCents: used.field === "rate" ? used.cents : rateFrom(used.cents, seconds, minutes),
      currency:
        currencyIn(named) ?? (named || currencyIn(cellOf(header, columns, used.field)) || currencyIn(used.text)),
    };
  };
}
