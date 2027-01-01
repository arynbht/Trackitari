/** Turns a day of commits into stretches of time a person can accept. Minutes are after midnight. */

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

/**
 * Commits on one project at most `gap` minutes apart make a stretch from `lead` minutes before the
 * first to the last. Minutes in `taken` are cut away, and no two stretches share a minute: the one
 * whose commits started first keeps it.
 */
export function sessionsFrom(events: Commit[], taken: Span[], { gap, lead }: { gap: number; lead: number }): Stretch[] {
  const claimed = [...taken];
  const stretches: Stretch[] = [];
  for (const session of sessionsOf(events, gap)) {
    const [first] = session;
    const last = session[session.length - 1] ?? first;
    const whole = { start: Math.max(0, first.minute - lead), end: last.minute };
    const free = leftOf(whole, claimed).filter((span) => span.end - span.start >= SHORTEST);
    claimed.push(...free);
    stretches.push(...free.map((span) => ({ ...span, ...about(session) })));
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
  const [{ projectId, place }] = session;
  const commits = session.filter((event) => event.source === "commits").length;
  if (!commits) {
    return {
      projectId,
      source: "claude_code" as const,
      label: place ? `Claude Code in ${place}` : "Claude Code",
      note: "",
    };
  }
  const count = `${commits} ${commits === 1 ? "commit" : "commits"}`;
  return {
    projectId,
    source: "commits" as const,
    label: place ? `${count} to ${place}` : count,
    note: noteFrom(session),
  };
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
