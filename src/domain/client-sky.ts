import { EVEN } from "./day";

/** `free` time isn't billable. `open` is waiting for a bill, or on a draft nobody has sent. */
export type TimeState = "paid" | "sent" | "open" | "free";

/** The time of one month at one rate that stands the same way. */
export type MonthWork = { month: string; state: TimeState; rateCents: number; minutes: number; cents: number };

export type SkyMonth = {
  /** "2026-12" */
  month: string;
  minutes: number;
  cents: number;
  /** The tallest block, out of 1, which is where the month's words stand. */
  tall: number;
  blocks: { key: string; state: TimeState; minutes: number; rateCents: number; width: number; tall: number }[];
};

const MONTHS = 12;

/** "2026-12", or any day in it, as "Dec" or "Dec 2026". */
export function monthName(day: string, withYear = false): string {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    year: withYear ? "numeric" : undefined,
  });
  return format.format(new Date(`${day.slice(0, 7)}-01T00:00:00Z`));
}

/** The first month of the picture: twelve of them, this one last. */
export function firstMonth(today: string): string {
  const [year = 0, month = 0] = today.split("-").map(Number);
  return new Date(Date.UTC(year, month - MONTHS, 1)).toISOString().slice(0, 7);
}

function monthsTo(today: string): string[] {
  const [year = 0, month = 0] = firstMonth(today).split("-").map(Number);
  return Array.from({ length: MONTHS }, (_, i) => new Date(Date.UTC(year, month - 1 + i, 1)).toISOString().slice(0, 7));
}

/** A client's last twelve months. Wider is more hours, taller is a higher rate. */
export function clientSky(work: MonthWork[], today: string, even = false): SkyMonth[] {
  const highest = Math.max(0, ...work.map(({ rateCents, state }) => (state === "free" ? 0 : rateCents)));
  const tallOf = ({ state, rateCents }: MonthWork) => {
    if (even) return EVEN;
    return state === "free" || !highest ? 0.25 : Math.max(0.2, rateCents / highest);
  };
  const months = monthsTo(today).map((month) => ({ month, rows: work.filter((row) => row.month === month) }));
  const sum = (rows: MonthWork[], of: "minutes" | "cents") => rows.reduce((total, row) => total + row[of], 0);
  const busiest = Math.max(1, ...months.map(({ rows }) => sum(rows, "minutes")));
  return months.map(({ month, rows }) => ({
    month,
    minutes: sum(rows, "minutes"),
    cents: sum(rows, "cents"),
    tall: Math.max(0, ...rows.map(tallOf)),
    blocks: rows
      .map((row) => ({
        key: `${row.state} ${row.rateCents}`,
        state: row.state,
        minutes: row.minutes,
        rateCents: row.rateCents,
        width: (row.minutes / busiest) * 100,
        tall: tallOf(row),
      }))
      .sort((a, b) => b.tall - a.tall || a.key.localeCompare(b.key)),
  }));
}

/** The middle of how long they took, so one bill that was forgotten doesn't change it. Null when none was paid. */
export function usualDays(days: number[]): number | null {
  if (!days.length) return null;
  const sorted = [...days].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? 0;
  return sorted.length % 2 ? upper : Math.round(((sorted[middle - 1] ?? upper) + upper) / 2);
}
