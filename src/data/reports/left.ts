import { formatMoney } from "@/domain/money";
import { sumOf, type Row, type Sheet } from "@/domain/sheet";
import { saySpan, spanOnPaper } from "@/domain/span";
import { NAMED, type EarnedAsked, type EarnedRow } from "./grouping";

export type Left = { says: string; sheet: Sheet };

const ABOUT =
  "An expense a client pays back is in what you earned, and its cost is in what you spent, so only what you add on top is left of it. Expenses count on the day you spent them, whoever pays them. Your own taxes still come off what is left.";

/** What is left of the money earned once expenses are taken off, for each row of the report. Null when nothing was spent. */
export function leftAfterExpenses(all: EarnedRow[], { by, ...span }: EarnedAsked, currency: string): Left | null {
  if (!all.some((row) => row.spentCents)) return null;
  const ofProject = by === "project";
  const rows = all
    .filter((row) => row.earnedCents || row.spentCents)
    .map(({ key, name, detail, color, href, earnedCents, backCents, spentCents }): Row => ({
      key,
      color: color ?? undefined,
      href: href ?? undefined,
      cells: [
        name,
        ...(ofProject ? [detail] : []),
        earnedCents,
        backCents || null,
        spentCents || null,
        earnedCents - spentCents,
      ],
    }));
  const first = ofProject ? 2 : 1;
  const totals = [0, 1, 2, 3].map((at) => sumOf(rows, first + at));
  const [earned = 0, , spent = 0, left = 0] = totals.map((cents) => cents ?? 0);
  const say = (cents: number) => formatMoney(cents, currency);
  return {
    says: `${say(earned)} earned ${saySpan(span)}, less ${say(spent)} spent, leaves ${say(left)}.`,
    sheet: {
      title: `Left after expenses by ${by}, ${spanOnPaper(span)}`,
      about: [ABOUT],
      file: `Left after expenses by ${by} ${span.from} to ${span.to}`,
      days: [span.from, span.to],
      currency,
      groups: [],
      columns: [
        { name: NAMED[by], kind: "text" },
        ...(ofProject ? [{ name: "Client", kind: "text" as const }] : []),
        ...["Earned", "Of it, expenses", "Spent", "Left"].map((name) => ({ name, kind: "money" as const })),
      ],
      sections: [{ group: [], rows }],
      total: rows.length > 1 ? ["In all", ...(ofProject ? [null] : []), ...totals] : undefined,
    },
  };
}
