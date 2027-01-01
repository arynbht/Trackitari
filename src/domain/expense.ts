import { z } from "zod";
import { addDays } from "./time";

/** What money goes on, in the words a tax form would understand. */
export const CATEGORIES = {
  travel: "Travel",
  driving: "Driving",
  meals: "Meals",
  software: "Software and services",
  equipment: "Equipment",
  supplies: "Supplies",
  office: "Office and rent",
  phone: "Phone and internet",
  help: "People you hired",
  marketing: "Marketing",
  training: "Training",
  insurance: "Insurance",
  fees: "Fees and legal",
  other: "Something else",
} as const;

export type Category = keyof typeof CATEGORIES;

export const CATEGORY_KEYS = Object.keys(CATEGORIES) as [Category, ...Category[]];

/** What the client pays back: the cost with the percentage on top. The database works out the same sum. */
export const chargeOf = (amountCents: number, markupBasisPoints: number): number =>
  amountCents + Math.round((amountCents * markupBasisPoints) / 10_000);

/** "10", "12.5", "10%" as hundredths of a percent. Empty is none, and null is not a percentage. */
export function parsePercent(text: string): number | null {
  const cleaned = text.trim().replace(/\s*%$/, "");
  if (!cleaned) return 0;
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(cleaned)) return null;
  const points = Math.round(Number(cleaned) * 100);
  return points <= 10_000 ? points : null;
}

/** A whole year, or one month of it. */
export type Span = { year: number; month: string | null; from: string; to: string };

const EARLIEST = 1970;

/** The days to show for `?when=`, such as "2026" or "2026-12". Anything else, or later than now, is this year. */
export function spanFrom(asked: string | null, today: string): Span {
  const thisYear = Number(today.slice(0, 4));
  const [year = "", month] = (asked ?? "").split("-");
  const first = z.iso.date().safeParse(`${year}-${month ?? "01"}-01`);
  if (!first.success || Number(year) < EARLIEST || first.data > today) return wholeYear(thisYear);
  if (month === undefined) return wholeYear(Number(year));
  const next = addDays(first.data, 31).slice(0, 7);
  return { year: Number(year), month: `${year}-${month}`, from: first.data, to: addDays(`${next}-01`, -1) };
}

const wholeYear = (year: number): Span => ({ year, month: null, from: `${year}-01-01`, to: `${year}-12-31` });

const named = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options });
  return (month: string) => format.format(new Date(`${month}-01T00:00:00Z`));
};
/** "December 2026" */
export const longMonth = named({ month: "long", year: "numeric" });
/** "Dec" */
export const shortMonth = named({ month: "short" });

export const spanName = ({ year, month }: Span): string => (month ? longMonth(month) : String(year));

type Spent = {
  day: string;
  category: Category;
  amountCents: number;
  /** Null for the person's own. */
  client: { color: string } | null;
};

const totalOf = (spent: { amountCents: number }[]) => spent.reduce((sum, one) => sum + one.amountCents, 0);

/** What went on each category, the most first. */
export function byCategory(spent: Spent[]): { category: Category; cents: number }[] {
  const groups = Map.groupBy(spent, (one) => one.category);
  return [...groups]
    .map(([category, ones]) => ({ category, cents: totalOf(ones) }))
    .sort((a, b) => b.cents - a.cents || CATEGORIES[a.category].localeCompare(CATEGORIES[b.category]));
}

/** Each month with something in it, in the order it is given. */
export const byMonth = <T extends Spent>(spent: T[]): { month: string; cents: number; spent: T[] }[] =>
  [...Map.groupBy(spent, (one) => one.day.slice(0, 7))].map(([month, ones]) => ({
    month,
    cents: totalOf(ones),
    spent: ones,
  }));

/** One month of the picture. Its parts are shares of the month, by client colour, and null is the person's own. */
export type PictureMonth = {
  month: string;
  cents: number;
  /** A share of the most spent in a month. */
  tall: number;
  parts: { color: string | null; share: number }[];
};

/** The twelve months of a year, each as tall as what was spent in it. */
export function yearPicture(spent: Spent[], year: number): PictureMonth[] {
  const filled = new Map(byMonth(spent).map((one) => [one.month, one]));
  const most = Math.max(1, ...[...filled.values()].map(({ cents }) => cents));
  return Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, "0")}`;
    const { cents, spent: ones } = filled.get(month) ?? { cents: 0, spent: [] };
    const parts = [...Map.groupBy(ones, (one) => one.client?.color ?? null)]
      .map(([color, its]) => ({ color, share: totalOf(its) / cents }))
      .sort((a, b) => Number(a.color === null) - Number(b.color === null) || b.share - a.share);
    return { month, cents, tall: cents / most, parts };
  });
}
