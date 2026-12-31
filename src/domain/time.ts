/** Dates are "2026-12-09" strings and durations are whole minutes. Instants are Dates. */

/** 81 becomes "1:21". */
export function formatMinutes(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

/** Minutes after midnight as a clock time: 827 becomes "1:47", or "1:47 pm". */
export function formatClock(minuteOfDay: number, withHalf = false): string {
  const hour = Math.floor(minuteOfDay / 60) % 24;
  const time = `${hour % 12 || 12}:${String(minuteOfDay % 60).padStart(2, "0")}`;
  return withHalf ? `${time} ${hour < 12 ? "am" : "pm"}` : time;
}

function partsIn(instant: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

export const localDate = (instant: Date, timezone: string): string => partsIn(instant, timezone).date;

export const minuteOfDay = (instant: Date, timezone: string): number => partsIn(instant, timezone).minutes;

/** The instant a local clock time means. Right across a change of the clocks. */
export function instantAt(date: string, minutes: number, timezone: string): Date {
  const wanted = Date.parse(`${date}T00:00:00Z`) + minutes * 60_000;
  let guess = wanted;
  for (let i = 0; i < 2; i++) {
    const seen = partsIn(new Date(guess), timezone);
    guess += wanted - (Date.parse(`${seen.date}T00:00:00Z`) + seen.minutes * 60_000);
  }
  return new Date(guess);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** The Monday of the week a date is in. */
export function weekStart(date: string): string {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((day + 6) % 7));
}

export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

const DATE_STYLES = {
  /** With the year, for papers people keep. */
  full: { month: "short", day: "numeric", year: "numeric" },
  /** Dec 9 */
  short: { month: "short", day: "numeric" },
  /** Wednesday, December 9 */
  long: { weekday: "long", month: "long", day: "numeric" },
  /** Wed */
  weekday: { weekday: "short" },
} as const;

export function formatDate(date: string, style: keyof typeof DATE_STYLES = "short"): string {
  const format = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...DATE_STYLES[style] });
  return format.format(new Date(`${date}T00:00:00Z`));
}
