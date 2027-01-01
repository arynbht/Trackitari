const CLOCK = /^(\d+):([0-5]\d)(?::([0-5]\d))?$/;
const HOURS = /^(\d*[.,]?\d+)$/;
const UNITS = /^(?:(\d*[.,]?\d+)\s*(?:h|hrs?|hours?))?\s*(?:(\d+)\s*(?:m|mins?|minutes?))?$/i;

const hoursIn = (text: string) => Math.round(Number(text.replace(",", ".")) * 60);

function clockSeconds(text: string): number | null {
  const clock = CLOCK.exec(text);
  return clock && Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3] ?? 0);
}

/** The same length to the second, where it is written that exactly: 0:00:10, or 0.33 hours. */
export function readSeconds(text: string): number | null {
  const typed = text.trim();
  return clockSeconds(typed) ?? (HOURS.test(typed) ? Math.round(Number(typed.replace(",", ".")) * 3600) : null);
}

/**
 * A length of time as people and other time trackers write it, in whole minutes: 1.5, 1,5, 1:30,
 * 1:30:00 or 1h 30m. Seconds round to the nearest minute, and a few of them still count as one.
 * Null when it isn't a length.
 */
export function readLength(text: string): number | null {
  const typed = text.trim();
  const seconds = clockSeconds(typed);
  if (seconds !== null) return seconds ? Math.max(1, Math.round(seconds / 60)) : 0;
  const decimal = HOURS.exec(typed);
  if (decimal) return hoursIn(decimal[1]!);
  const [, hours, minutes] = UNITS.exec(typed) ?? [];
  if (hours === undefined && minutes === undefined) return null;
  return hoursIn(hours ?? "0") + Number(minutes ?? 0);
}

/** Minutes as they are typed, and the same again when that is read: 7:20 isn't a round number of hundredths. */
export const typedHours = (minutes: number) =>
  minutes % 3 ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}` : String(minutes / 60);
