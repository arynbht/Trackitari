// What is typed into the estimate form, and what it comes to.
import type { EstimateSheet } from "@/data/estimate-sheet";
import { readLength } from "@/domain/length";
import { hourlyAmount, parseMoney } from "@/domain/money";
import { typedAmount } from "../../clients/project-dialog";

export type Line = {
  key: number;
  kind: "hours" | "fixed";
  description: string;
  hours: string;
  rate: string;
  amount: string;
};

export type Fields = { clientId: string; title: string; validUntil: string; note: string; lines: Line[] };

/** What a typed line comes to. A part that can't be read is null. */
export function readLine({ kind, hours, rate, amount }: Line) {
  if (kind === "fixed") return { minutes: null, rateCents: null, amountCents: parseMoney(amount) || null };
  const minutes = readLength(hours) || null;
  const rateCents = parseMoney(rate);
  const amountCents = minutes !== null && rateCents !== null ? hourlyAmount(minutes, rateCents) : null;
  return { minutes, rateCents, amountCents };
}

export const totalOf = (lines: Line[]) => lines.reduce((sum, line) => sum + (readLine(line).amountCents ?? 0), 0);

/** `numberedOn` is today when it is about to get its number, and null while it stays a draft. */
export function problemsIn({ clientId, title, validUntil, lines }: Fields, numberedOn: string | null) {
  return {
    client: clientId ? null : "Choose a client.",
    title: title.trim() ? null : "Give the estimate a title.",
    validUntil:
      numberedOn && validUntil && validUntil < numberedOn
        ? "That day has passed. Choose a later one or leave it empty."
        : null,
    none: lines.length ? null : "Add at least one line.",
    lines: lines.map((line) => {
      const { minutes, rateCents, amountCents } = readLine(line);
      return {
        description: line.description.trim() ? null : "Say what this line is for.",
        hours: line.kind === "hours" && minutes === null ? "Enter the hours, such as 8, 1.5 or 1h 30m." : null,
        rate: line.kind === "hours" && rateCents === null ? "Enter a rate, such as 110." : null,
        amount: line.kind === "fixed" && amountCents === null ? "Enter an amount, such as 250 or 99.50." : null,
      };
    }),
  };
}

export type Problems = ReturnType<typeof problemsIn>;

export const isClean = ({ lines, ...rest }: Problems) =>
  [rest, ...lines].every((part) => Object.values(part).every((problem) => !problem));

/** What the actions take. Only call it on fields with no problems. */
export function asInput(id: string | null, { clientId, title, validUntil, note, lines }: Fields) {
  return {
    id,
    clientId,
    title,
    validUntil: validUntil || null,
    note,
    lines: lines.map((line) => {
      const { description } = line;
      const { minutes, rateCents, amountCents } = readLine(line);
      return line.kind === "hours"
        ? { description, minutes: minutes!, rateCents: rateCents! }
        : { description, amountCents: amountCents! };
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
});

/** The same minutes again when it is read back: 7:20 isn't a round number of hundredths. */
const typedHours = (minutes: number) =>
  minutes % 3 ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}` : String(minutes / 60);

export function fieldsOf(sheet: EstimateSheet | null, usualRate: string): Fields {
  if (!sheet) return { clientId: "", title: "", validUntil: "", note: "", lines: [blankLine(0, "hours", usualRate)] };
  const { clientId, title, validUntil, note, lines } = sheet;
  return {
    clientId,
    title,
    validUntil: validUntil ?? "",
    note,
    lines: lines.map(({ description, minutes, rateCents, amountCents }, key) =>
      minutes === null
        ? { ...blankLine(key, "fixed"), description, amount: typedAmount(amountCents) }
        : { ...blankLine(key, "hours", typedAmount(rateCents)), description, hours: typedHours(minutes) },
    ),
  };
}

/** The lines at the new client's rate, where the rate is still the one they started with. */
export const atRateOf = (lines: Line[], before: string, after: string): Line[] =>
  lines.map((line) => (line.kind === "hours" && line.rate === before ? { ...line, rate: after } : line));
