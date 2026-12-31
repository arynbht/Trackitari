// What is typed into the estimate editor, and what it comes to.
import { hourlyAmount, parseMoney } from "@/domain/money";
import { parseQuickAdd } from "@/domain/quick-add";
import type { estimateOf } from "@/server/estimates";

export type EditedEstimate = Pick<
  NonNullable<Awaited<ReturnType<typeof estimateOf>>>,
  "id" | "clientId" | "clientName" | "title" | "validUntil" | "projectId" | "status" | "lines"
>;

export type Line = {
  key: number;
  kind: "hours" | "fixed";
  description: string;
  hours: string;
  rate: string;
  amount: string;
};

export type Fields = { clientId: string; title: string; validUntil: string; lines: Line[] };

/** A length the quick-add box would read, or a plain number of hours, which may be over a day. */
export function readHours(text: string): number | null {
  const typed = text.trim();
  const plain = /^(\d{1,4}(?:\.\d{1,2})?)\s*(?:h|hrs?|hours?)?$/i.exec(typed);
  if (plain) return Math.round(Number(plain[1]) * 60) || null;
  const work = { id: "work", name: "work", clientId: "", clientName: "work" };
  const read = parseQuickAdd(`work ${typed}`, [work]);
  return read.ok && read.start === null && !read.note ? read.minutes : null;
}

/** What a typed line comes to. A part that can't be read is null. */
export function readLine({ kind, hours, rate, amount }: Line) {
  if (kind === "fixed") {
    return { minutes: null, rateCents: null, amountCents: parseMoney(amount) || null };
  }
  const minutes = readHours(hours);
  const rateCents = parseMoney(rate);
  const amountCents = minutes !== null && rateCents !== null ? hourlyAmount(minutes, rateCents) : null;
  return { minutes, rateCents, amountCents };
}

export function problemsIn({ clientId, title, validUntil, lines }: Fields, sendingOn: string | null) {
  return {
    client: clientId ? null : "Choose a client.",
    title: title.trim() ? null : "Give the estimate a title.",
    validUntil:
      sendingOn && validUntil && validUntil < sendingOn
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
export function asInput(id: string | null, { clientId, title, validUntil, lines }: Fields) {
  return {
    id,
    clientId,
    title: title.trim(),
    validUntil: validUntil || null,
    lines: lines.map((line) => {
      const { minutes, rateCents, amountCents } = readLine(line);
      const description = line.description.trim();
      return line.kind === "hours"
        ? { description, minutes: minutes!, rateCents: rateCents! }
        : { description, amountCents: amountCents! };
    }),
  };
}

const asTyped = (cents: number) => (cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100));

export const blankLine = (key: number, kind: Line["kind"], rate = ""): Line => ({
  key,
  kind,
  description: "",
  hours: "",
  rate,
  amount: "",
});

export function fieldsOf(estimate: EditedEstimate | null): Fields {
  if (!estimate) return { clientId: "", title: "", validUntil: "", lines: [blankLine(0, "hours")] };
  return {
    clientId: estimate.clientId,
    title: estimate.title,
    validUntil: estimate.validUntil ?? "",
    lines: estimate.lines.map(({ description, minutes, rateCents, amountCents }, key) =>
      minutes === null
        ? { ...blankLine(key, "fixed"), description, amount: asTyped(amountCents) }
        : {
            ...blankLine(key, "hours", asTyped(rateCents ?? 0)),
            description,
            hours: String(Math.round((minutes / 60) * 100) / 100),
          },
    ),
  };
}

/** Where the estimate stands and its lines: as typed here, unless someone sent it before this page opened. */
export function shownAs(estimate: EditedEstimate | null, fields: Fields, link: string | null) {
  const status = link ? "sent" : (estimate?.status ?? "draft");
  if (estimate && status !== "draft" && !link) return { status, lines: estimate.lines };
  const lines = fields.lines.map((line) => {
    const { minutes, rateCents, amountCents } = readLine(line);
    return { description: line.description, minutes, rateCents, amountCents: amountCents ?? 0 };
  });
  return { status, lines };
}
