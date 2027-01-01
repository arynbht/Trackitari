/** Reads the amounts of a file another program wrote, in American or in European writing. */

const KNOWN = new Set(Intl.supportedValuesOf("currency"));
const SIGNS: Record<string, string> = { "€": "EUR", "£": "GBP", "₹": "INR", zł: "PLN" };
const ANY_SIGN = /[A-Z]{3}|[$€£₹]|zł|[\s']/g;
const NUMBER = /^(\d+|\d{1,3}(?:([.,])\d{3})(?:\2\d{3})*)(?:([.,])(\d+))?$/;
const WHOLE = /^[1-9]\d{0,2}([.,])\d{3}(?:\1\d{3})*$/;

export type DecimalMark = "," | "." | null;

/**
 * What stands before the cents in these cells. Null when none of them has cents to tell by: a mark with three
 * digits after it may be for thousands, unless there is only a zero before it.
 */
export function decimalMark(cells: string[]): DecimalMark {
  const ends = (mark: RegExp) => cells.some((cell) => mark.test(cell.replace(ANY_SIGN, "")));
  const comma = ends(/,(\d{1,2}|\d{4,})$|^0,\d+$/);
  return comma === ends(/\.(\d{1,2}|\d{4,})$|^0\.\d+$/) ? null : comma ? "," : ".";
}

/** "1,234.50", "1.234,50 €" or "EUR 45" in cents. "1.234" is a thousand and more, unless the file's cents say otherwise. */
export function readFileAmount(text: string, mark: DecimalMark): number | null {
  const bare = text.replace(ANY_SIGN, "");
  const thousands = WHOLE.exec(bare);
  if (thousands && thousands[1] !== mark) return inCents(bare.replace(/[.,]/g, ""), "");
  const [, whole, between, point, cents = ""] = NUMBER.exec(bare) ?? [];
  if (whole === undefined || (between && between === point)) return null;
  return inCents(whole.replace(/[.,]/g, ""), cents);
}

const inCents = (whole: string, rest: string) =>
  whole.length > 9 ? null : Math.round(Number(`${whole}.${rest || "0"}`) * 100);

/** The currency some words name: a code such as EUR, or "$" for dollars of any country. */
export function currencyIn(text: string): string | null {
  const code = text.match(/\b[A-Z]{3}\b/g)?.find((word) => KNOWN.has(word));
  if (code) return code;
  const sign = Object.keys(SIGNS).find((one) => text.includes(one));
  return sign ? SIGNS[sign]! : text.includes("$") ? "$" : null;
}

/** Whether what a file calls its currency is the one the person bills in. */
export function isCurrency(found: string, currency: string): boolean {
  const name = new Intl.DisplayNames("en-US", { type: "currency" }).of(currency);
  const sign = new Intl.NumberFormat("en-US", { style: "currency", currency, currencyDisplay: "narrowSymbol" })
    .formatToParts(1)
    .find((part) => part.type === "currency")?.value;
  return [currency, sign, name?.toLowerCase()].some((one) => one === found || one === found.toLowerCase());
}
