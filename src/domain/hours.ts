const PLAIN = /^(\d{1,4})?(?:[.,](\d{1,2}))?$/;
const COLON = /^(\d{1,2}):([0-5]\d)$/;
const WORDS =
  /^(?:(\d{1,2}(?:[.,]\d{1,2})?)\s*(?:h|hrs?|hours?))?\s*(?:and\s+)?(?:(\d{1,4})\s*(?:m|mins?|minutes?))?$/i;

/** Minutes from a typed length: "1:30", "1.5", "90m" and "1h 30m" are all 90. Null when it isn't one. */
export function parseHours(text: string): number | null {
  const typed = text.trim();
  if (!typed) return null;
  const colon = COLON.exec(typed);
  if (colon) return Number(colon[1]) * 60 + Number(colon[2]);
  const plain = PLAIN.exec(typed);
  if (plain) return Math.round(Number(`${plain[1] ?? 0}.${plain[2] ?? 0}`) * 60);
  const words = WORDS.exec(typed);
  if (!words) return null;
  return Math.round(Number((words[1] ?? "0").replace(",", ".")) * 60) + Number(words[2] ?? 0);
}

const DAY = 24 * 60;

/** What is wrong with a typed length, in words, or null when it is fine. */
export function hoursProblem(minutes: number | null): string | null {
  if (minutes === null) return "Type how long it took, such as 1:30, 1.5 or 90m.";
  if (minutes < 1) return "Type how long it took. To delete time, open it.";
  if (minutes > DAY) return "That is longer than a day. For minutes, type an m after the number, such as 90m.";
  return null;
}
