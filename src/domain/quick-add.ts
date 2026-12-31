/** Turns "45m call with Harbor at 2" into time on a client. */

export type QuickAddProject = { id: string; name: string; clientId: string; clientName: string };

export type QuickAdd =
  { ok: true; projectId: string; minutes: number; start: number | null; note: string } | { ok: false; error: string };

const CLOCK = String.raw`(\d{1,2})(?::(\d{2}))?\s*(am|pm)?`;
const RANGE = new RegExp(
  String.raw`\b(?:from\s+)?${CLOCK}\s*(?:-|–|to|until)\s*${CLOCK}(?!\s*(?:m|h|min|hours?)\b)\b`,
  "i",
);
const AT = new RegExp(String.raw`\bat\s+${CLOCK}\b`, "i");
const HOURS = /\b(\d{1,2}(?:\.\d{1,2})?)\s*(?:h|hrs?|hours?)\b\s*(?:(?:and\s+)?(\d{1,2})\s*(?:m|mins?|minutes?)\b)?/i;
const SHORT = /\b(\d{1,2})(?::|h)(\d{2})\b/i;
const MINUTES = /\b(\d{1,3})\s*(?:m|mins?|minutes?)\b/i;

/** Minutes after midnight. With no am or pm, 1 to 6 are the afternoon and 7 to 12 are the day. */
function clock(hour: string | undefined, minute: string | undefined, half: string | undefined): number | null {
  const h = Number(hour);
  const m = Number(minute ?? 0);
  if (h > 23 || m > 59 || (half && (h < 1 || h > 12))) return null;
  if (half) return ((h % 12) + (half.toLowerCase() === "pm" ? 12 : 0)) * 60 + m;
  return (h >= 1 && h <= 6 ? h + 12 : h) * 60 + m;
}

function duration(text: string): { minutes: number; rest: string } | null {
  for (const [pattern, read] of [
    [HOURS, (m: RegExpExecArray) => Math.round(Number(m[1]) * 60) + Number(m[2] ?? 0)],
    [SHORT, (m: RegExpExecArray) => Number(m[1]) * 60 + Number(m[2])],
    [MINUTES, (m: RegExpExecArray) => Number(m[1])],
  ] as const) {
    const match = pattern.exec(text);
    if (match) return { minutes: read(match), rest: text.replace(match[0], " ") };
  }
  return null;
}

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [];

/**
 * The project whose client and name share the most words with the text. A whole word counts a little
 * more than the start of one, so a "call with Harbor" is Harbor's and not Calloway's. First one wins a tie.
 */
function findProject(text: string, projects: QuickAddProject[]): QuickAddProject | null {
  const said = wordsOf(text);
  const match = (word: string) =>
    said.includes(word) ? 11 : said.some((s) => s.length >= 4 && word.startsWith(s)) ? 10 : 0;
  const heard = (name: string) => wordsOf(name).reduce((sum, word) => sum + match(word), 0);
  let best: QuickAddProject | null = null;
  let most = 0;
  for (const project of projects) {
    const score = heard(project.clientName) * 2 + heard(project.name);
    if (score > most) [best, most] = [project, score];
  }
  return best;
}

function tidy(text: string, client: string): string {
  const note = text
    .replace(/\s+/g, " ")
    .replace(/^[\s,:-]+|[\s,:-]+$/g, "")
    .replace(/^(?:on|for|with)\s+/i, "");
  const onlyClient = wordsOf(note).every((word) => wordsOf(client).includes(word));
  return onlyClient ? "" : note.charAt(0).toUpperCase() + note.slice(1);
}

type When = { start: number | null; minutes: number | null; rest: string };

/** Reads the clock times and the length, and leaves the rest of the words. */
function readWhen(text: string): When | { error: string } {
  const range = RANGE.exec(text);
  if (range) {
    const start = clock(range[1], range[2], range[3] ?? range[6]);
    const end = clock(range[4], range[5], range[6]);
    if (start !== null && end !== null && end > start) {
      return { start, minutes: end - start, rest: text.replace(range[0], " ") };
    }
  }
  const at = AT.exec(text);
  const start = at && clock(at[1], at[2], at[3]);
  if (at && start === null) return { error: `“${at[0]}” isn't a time. Try “at 2:30”.` };
  const long = duration(at ? text.replace(at[0], " ") : text);
  return { start, minutes: long?.minutes ?? null, rest: long?.rest ?? text };
}

/** Give `projects` with the most recently used first. */
export function parseQuickAdd(text: string, projects: QuickAddProject[]): QuickAdd {
  const when = readWhen(text);
  if ("error" in when) return { ok: false, error: when.error };
  const { start, minutes, rest } = when;
  if (!minutes) return { ok: false, error: "How long did it take? Start with a length, such as “45m” or “1h 30m”." };
  if (minutes > 24 * 60) return { ok: false, error: "That is longer than a day." };
  const project = findProject(rest, projects);
  if (project) {
    return { ok: true, projectId: project.id, minutes, start, note: tidy(rest, project.clientName) };
  }
  const example = projects[0]?.clientName.split(" ")[0];
  return { ok: false, error: example ? `Who was it for? Name a client, such as ${example}.` : "Add a client first." };
}
