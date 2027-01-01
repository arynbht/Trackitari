/** Turns a day of commits into stretches of time a person can accept. Minutes are after midnight. */

import { inARow } from "./today-words";

/** A commit, or a sign of life from a coding session, which has no title. */
export type Commit = {
  projectId: string | null;
  minute: number;
  title: string;
  /** The name of what was committed to, or empty when nobody knows. */
  place: string;
  source: "commits" | "claude_code";
};

export type Span = { start: number; end: number };

export type Stretch = Span & {
  projectId: string | null;
  source: Commit["source"] | "calendar";
  label: string;
  note: string;
};

type Session = [Commit, ...Commit[]];

const SHORTEST = 10;
const NOTE_LENGTH = 200;
const PREFIX = /^(feat|fix|chore|docs|style|refactor|perf|test|build|ci|revert)(\([^)]*\))?!?:\s*/i;
const MERGE = /^Merge (branch(es)?|pull request|remote-tracking branch(es)?|tag|commit) /;

type Rules = {
  gap: number;
  lead: number;
  /** How many minutes the day has. Work that began before it or went on after it is cut to it. */
  day?: number;
};

/**
 * Commits on one project at most `gap` minutes apart make a stretch from `lead` minutes before the
 * first to the last. Minutes in `taken` are cut away, and no two stretches share a minute: the one
 * whose commits started first keeps it.
 */
export function sessionsFrom(events: Commit[], taken: Span[], { gap, lead, day = Infinity }: Rules): Stretch[] {
  const claimed = [...taken];
  const stretches: Stretch[] = [];
  for (const session of sessionsOf(events, gap)) {
    const [first] = session;
    const last = session[session.length - 1] ?? first;
    const whole = { start: Math.max(0, first.minute - lead), end: Math.min(day, last.minute) };
    const free = leftOf(whole, claimed).filter((span) => span.end - span.start >= SHORTEST);
    claimed.push(...free);
    stretches.push(...free.map((span) => ({ ...span, ...about(partOn(session, day)) })));
  }
  return stretches.sort((a, b) => a.start - b.start);
}

/** In the order they started. */
function sessionsOf(commits: Commit[], gap: number): Session[] {
  const sessions: Session[] = [];
  const latest = new Map<string | null, Session>();
  for (const commit of [...commits].sort((a, b) => a.minute - b.minute)) {
    const session = latest.get(commit.projectId);
    if (session && commit.minute - (session[session.length - 1] ?? commit).minute <= gap) {
      session.push(commit);
    } else {
      const started: Session = [commit];
      latest.set(commit.projectId, started);
      sessions.push(started);
    }
  }
  return sessions;
}

/** What happened on the day itself says what was done on it, unless only the start or end of the work was. */
function partOn(session: Session, day: number): Session {
  const [first, ...rest] = session.filter(({ minute }) => minute >= 0 && minute < day);
  return first ? [first, ...rest] : session;
}

function leftOf(whole: Span, claimed: Span[]): Span[] {
  let free = [whole];
  for (const cut of claimed) {
    free = free.flatMap((span) =>
      [
        { start: span.start, end: Math.min(span.end, cut.start) },
        { start: Math.max(span.start, cut.end), end: span.end },
      ].filter((part) => part.start < part.end),
    );
  }
  return free;
}

function about(session: Session) {
  const [{ projectId }] = session;
  const commits = session.filter((event) => event.source === "commits");
  if (!commits.length) {
    const places = [...new Set(session.flatMap(({ place }) => place || []))];
    const label = places.length ? `Claude Code in ${inARow(places)}` : "Claude Code";
    return { projectId, source: "claude_code" as const, label, note: "" };
  }
  return { projectId, source: "commits" as const, label: counted(commits), note: noteFrom(session) };
}

/** "3 commits to harbor-booking and 1 to harbor-site", so two folders of one project are told apart. */
function counted(commits: Commit[]): string {
  const places = new Map<string, number>();
  for (const { place } of commits) places.set(place, (places.get(place) ?? 0) + 1);
  return inARow(
    [...places].map(([place, count], i) => {
      const many = i ? String(count) : `${count} ${count === 1 ? "commit" : "commits"}`;
      return place ? `${many} to ${place}` : many;
    }),
  );
}

/** The titles, each once, as many whole ones as fit. */
function noteFrom(session: Session): string {
  const titles = new Map<string, string>();
  for (const { title } of session) {
    const said = title.trim().replace(PREFIX, "");
    const key = said.toLowerCase();
    if (said && !MERGE.test(said) && !titles.has(key)) titles.set(key, said);
  }
  let note = "";
  for (const title of titles.values()) {
    const longer = note ? `${note}, ${title}` : title;
    if (longer.length > NOTE_LENGTH) return note || `${title.slice(0, NOTE_LENGTH - 1)}…`;
    note = longer;
  }
  return note;
}
