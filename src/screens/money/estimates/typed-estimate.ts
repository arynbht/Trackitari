// What is typed into the estimate form, and what it comes to.
import type { EstimateSheet } from "@/data/estimate-sheet";
import { taxOn } from "@/domain/credit";
import { parsePercent } from "@/domain/expense";
import { readLength } from "@/domain/length";
import { hourlyAmount, parseMoney, type Ends } from "@/domain/money";
import { typedAmount } from "../../clients/project-dialog";

export type Line = {
  key: number;
  kind: "hours" | "fixed";
  description: string;
  /** One number, or a range such as "10 to 14". */
  hours: string;
  rate: string;
  /** One amount, or a range. */
  amount: string;
  optional: boolean;
};

export type Fields = {
  clientId: string;
  title: string;
  validUntil: string;
  note: string;
  /** A percent, or empty. */
  tax: string;
  lines: Line[];
};

const NOTHING = { from: null, to: null };

/** Both ends of "10 to 14" or "10 - 14". `to` is null for a single one, and both are when it can't be read. */
function readEnds(text: string, read: (part: string) => number | null): { from: number | null; to: number | null } {
  const [low = "", high, more] = text.split(/\s*[-–]\s*|\s+to\s+/i);
  const from = read(low) || null;
  if (from === null || more !== undefined) return NOTHING;
  if (high === undefined) return { from, to: null };
  const to = read(high);
  return to === null ? NOTHING : { from, to: to === from ? null : to };
}

/** What a typed line comes to. A part that can't be read is null. */
export function readLine({ kind, hours, rate, amount }: Line) {
  if (kind === "fixed") {
    const { from: amountCents, to: toAmountCents } = readEnds(amount, parseMoney);
    return { minutes: null, toMinutes: null, rateCents: null, amountCents, toAmountCents };
  }
  const { from: minutes, to: toMinutes } = readEnds(hours, readLength);
  const rateCents = parseMoney(rate);
  const worth = (length: number | null) =>
    length !== null && rateCents !== null ? hourlyAmount(length, rateCents) : null;
  return { minutes, toMinutes, rateCents, amountCents: worth(minutes), toAmountCents: worth(toMinutes) };
}

/** What some lines add up to, a part that can't be read as nothing. */
export function addUp(lines: Line[]): Ends {
  const read = lines.map(readLine);
  return {
    from: read.reduce((sum, line) => sum + (line.amountCents ?? 0), 0),
    to: read.reduce((sum, line) => sum + (line.toAmountCents ?? line.amountCents ?? 0), 0),
  };
}

/** The sums under the lines. Optional lines are in none of them. */
export function sumsOf({ lines, tax }: Pick<Fields, "lines" | "tax">) {
  const points = parsePercent(tax) ?? 0;
  const net = addUp(lines.filter((line) => !line.optional));
  const taxed = { from: taxOn(net.from, points), to: taxOn(net.to, points) };
  return { net, tax: taxed, total: { from: net.from + taxed.from, to: net.to + taxed.to }, points };
}

const BACKWARDS = "Put the smaller one first.";
const isBackwards = (from: number | null, to: number | null) => from !== null && to !== null && to < from;

/** `numberedOn` is today when it is about to get its number, and null while it stays a draft. */
export function problemsIn({ clientId, title, validUntil, tax, lines }: Fields, numberedOn: string | null) {
  return {
    client: clientId ? null : "Choose a client.",
    title: title.trim() ? null : "Give the estimate a title.",
    validUntil:
      numberedOn && validUntil && validUntil < numberedOn
        ? "That day has passed. Choose a later one or leave it empty."
        : null,
    tax: parsePercent(tax) === null ? "Enter a percent from 0 to 100, such as 8.25." : null,
    none: !lines.length
      ? "Add at least one line."
      : numberedOn && lines.every((line) => line.optional)
        ? "Add a line that isn’t optional, so that it comes to something."
        : null,
    lines: lines.map((line) => {
      const { minutes, toMinutes, rateCents, amountCents, toAmountCents } = readLine(line);
      const hourly = line.kind === "hours";
      const noHours = minutes === null ? "Enter the hours, such as 8, 1h 30m or 8 to 12." : null;
      const noAmount = amountCents === null ? "Enter an amount, such as 99.50 or 200 to 300." : null;
      return {
        description: line.description.trim() ? null : "Say what this line is for.",
        hours: hourly ? (noHours ?? (isBackwards(minutes, toMinutes) ? BACKWARDS : null)) : null,
        rate: hourly && rateCents === null ? "Enter a rate, such as 110." : null,
        amount: hourly ? null : (noAmount ?? (isBackwards(amountCents, toAmountCents) ? BACKWARDS : null)),
      };
    }),
  };
}

export type Problems = ReturnType<typeof problemsIn>;

export const isClean = ({ lines, ...rest }: Problems) =>
  [rest, ...lines].every((part) => Object.values(part).every((problem) => !problem));

/** What the actions take. Only call it on fields with no problems. */
export function asInput(id: string | null, { clientId, title, validUntil, note, tax, lines }: Fields) {
  return {
    id,
    clientId,
    title,
    validUntil: validUntil || null,
    note,
    taxBasisPoints: parsePercent(tax)!,
    lines: lines.map((line) => {
      const { description, optional } = line;
      const { minutes, toMinutes, rateCents, amountCents, toAmountCents } = readLine(line);
      return line.kind === "hours"
        ? { description, optional, minutes: minutes!, toMinutes, rateCents: rateCents! }
        : { description, optional, amountCents: amountCents!, toAmountCents };
    }),
  };
}

export const blankLine = (key: number, kind: Line["kind"], rate = ""): Line => ({
  key,
  kind,
  description: "",
  hours: "",
  rate,
  amount: "",
  optional: false,
});

/** The same minutes again when it is read back: 7:20 isn't a round number of hundredths. */
export const typedHours = (minutes: number) =>
  minutes % 3 ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}` : String(minutes / 60);

const typedEnds = (type: (value: number) => string, from: number, to: number | null) =>
  to === null ? type(from) : `${type(from)} to ${type(to)}`;

export function fieldsOf(sheet: EstimateSheet | null, usualRate: string): Fields {
  if (!sheet) {
    const lines = [blankLine(0, "hours", usualRate)];
    return { clientId: "", title: "", validUntil: "", note: "", tax: "", lines };
  }
  const { clientId, title, validUntil, note, taxBasisPoints, lines } = sheet;
  return {
    clientId,
    title,
    validUntil: validUntil ?? "",
    note,
    tax: taxBasisPoints ? String(taxBasisPoints / 100) : "",
    lines: lines.map(({ description, optional, minutes, toMinutes, rateCents, amountCents, toAmountCents }, key) => ({
      ...(minutes === null
        ? { ...blankLine(key, "fixed"), amount: typedEnds(typedAmount, amountCents, toAmountCents) }
        : {
            ...blankLine(key, "hours", typedAmount(rateCents)),
            hours: typedEnds(typedHours, minutes, toMinutes),
          }),
      description,
      optional,
    })),
  };
}

/** The lines at the new client's rate, where the rate is still the one they started with. */
export const atRateOf = (lines: Line[], before: string, after: string): Line[] =>
  lines.map((line) => (line.kind === "hours" && line.rate === before ? { ...line, rate: after } : line));
