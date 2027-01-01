import { and, asc, eq, gte, isNotNull, isNull, lt, ne, notInArray, or, sql } from "drizzle-orm";
import { sessionsFrom, type Span, type Stretch } from "@/domain/sessions";
import { addDays, instantAt, localDate } from "@/domain/time";
import type { Tx } from "./db";
import type { Me } from "./me";
import { activity, folders, suggestions, timeEntries } from "./schema";

/** Work at most `gap` minutes apart is one session, which began `lead` minutes before its first sign. */
export const RULES = { gap: 90, lead: 30 };
const SHORTEST = 10;
const DAY_MS = 86_400_000;
/** No time entry is longer, so nothing longer can be accepted. */
const LONGEST_MS = DAY_MS;

/**
 * A person's day. Its minutes are the ones that really passed since its midnight, so a day on which
 * the clocks change adds up.
 */
type Day = { start: Date; end: Date };

const dayOf = (date: string, timezone: string): Day => ({
  start: instantAt(date, 0, timezone),
  end: instantAt(addDays(date, 1), 0, timezone),
});

const minutesInto = (day: Day, instant: Date) => (instant.getTime() - day.start.getTime()) / 60_000;

const spanOn = (day: Day, start: Date, end: Date): Span => ({
  start: Math.floor(minutesInto(day, start)),
  end: Math.ceil(minutesInto(day, end)),
});

/** Replaces the day's undecided suggestions with what `activity` says. */
export async function suggestDay(tx: Tx, me: Me, date: string, now: Date): Promise<void> {
  const day = dayOf(date, me.timezone);
  const taken = await takenAround(tx, day, now);
  const meetings = await meetingsOn(tx, day, taken, now);
  const work = await workOn(tx, day, meetings.claimed);
  await replaceUndecided(tx, date, day, [...meetings.stretches, ...work]);
}

/** Does `suggestDay` once for each day something happened on, and for a day whose work it may have carried on. */
export async function suggestDays(tx: Tx, me: Me, moments: Date[], now: Date): Promise<void> {
  const around = [-RULES.gap, 0, RULES.gap];
  const dates = new Set(
    moments.flatMap((moment) =>
      around.map((minutes) => localDate(new Date(moment.getTime() + minutes * 60_000), me.timezone)),
    ),
  );
  for (const date of dates) await suggestDay(tx, me, date, now);
}

/**
 * What is logged, accepted or dismissed, from the day before to the day after: a meeting can run
 * over midnight.
 */
async function takenAround(tx: Tx, day: Day, now: Date): Promise<Span[]> {
  const from = new Date(day.start.getTime() - DAY_MS);
  const to = new Date(day.end.getTime() + DAY_MS);
  const logged = await tx
    .select({ startedAt: timeEntries.startedAt, minutes: timeEntries.minutes })
    .from(timeEntries)
    .where(
      and(
        isNotNull(timeEntries.startedAt),
        lt(timeEntries.startedAt, to),
        or(gte(timeEntries.startedAt, from), isNull(timeEntries.minutes)),
      ),
    );
  const decided = await tx
    .select({ startedAt: suggestions.startedAt, endedAt: suggestions.endedAt })
    .from(suggestions)
    .where(and(isNotNull(suggestions.decision), gte(suggestions.startedAt, from), lt(suggestions.startedAt, to)));
  const entries = logged.flatMap(({ startedAt, minutes }) => {
    if (!startedAt) return [];
    const endedAt = minutes === null ? now : new Date(startedAt.getTime() + minutes * 60_000);
    return [spanOn(day, startedAt, endedAt)];
  });
  return [...entries, ...decided.map(({ startedAt, endedAt }) => spanOn(day, startedAt, endedAt))];
}

/**
 * The day's meetings that are over, at their own times. `claimed` is every minute that commits and
 * sessions can't have, with those of a meeting that began the day before.
 */
async function meetingsOn(tx: Tx, day: Day, taken: Span[], now: Date) {
  const rows = await tx
    .select()
    .from(activity)
    .where(
      and(
        eq(activity.source, "calendar"),
        gte(activity.happenedAt, new Date(day.start.getTime() - DAY_MS)),
        lt(activity.happenedAt, day.end),
      ),
    )
    // Of two at the same time, the one kept first.
    .orderBy(asc(activity.happenedAt), asc(sql`${activity}.rowid`));
  const claimed = [...taken];
  const stretches: Stretch[] = [];
  for (const { projectId, title, happenedAt, endedAt } of rows) {
    if (!endedAt || endedAt > now || endedAt.getTime() - happenedAt.getTime() > LONGEST_MS) continue;
    const whole = spanOn(day, happenedAt, endedAt);
    const free = freeOf(whole, claimed);
    claimed.push(...free);
    if (happenedAt < day.start) continue;
    const about = { projectId, source: "calendar" as const, label: "From your calendar", note: title };
    stretches.push(...free.map((span) => ({ ...span, ...about })));
  }
  return { stretches, claimed };
}

/** The parts of a meeting nobody has claimed. A short meeting counts, a short leftover of one doesn't. */
function freeOf(whole: Span, claimed: Span[]): Span[] {
  let free = [whole];
  for (const cut of claimed) {
    free = free.flatMap((span) =>
      [
        { start: span.start, end: Math.min(span.end, cut.start) },
        { start: Math.max(span.start, cut.end), end: span.end },
      ].filter((part) => part.start < part.end),
    );
  }
  const length = ({ start, end }: Span) => end - start;
  return free.filter((part) => length(part) >= Math.min(SHORTEST, length(whole)));
}

/**
 * The day's commits and sessions as stretches, without the folders that aren't for a client. The days
 * beside it are read too, so that work over midnight is one piece of work cut in two.
 */
async function workOn(tx: Tx, day: Day, taken: Span[]): Promise<Stretch[]> {
  const rows = await tx
    .select({ event: activity, name: folders.name, path: folders.path })
    .from(activity)
    .leftJoin(folders, eq(folders.id, activity.folderId))
    .where(
      and(
        ne(activity.source, "calendar"),
        gte(activity.happenedAt, new Date(day.start.getTime() - DAY_MS)),
        lt(activity.happenedAt, new Date(day.end.getTime() + DAY_MS)),
        or(isNull(folders.id), eq(folders.notForAClient, false)),
      ),
    );
  // A folder with no project is grouped by itself: two of them may be for different people.
  const noProject = new Set(rows.filter(({ event }) => !event.projectId).map(({ event }) => event.folderId));
  const placeOf = placesIn(rows);
  const events = rows.map(({ event, name, path }) => ({
    projectId: event.projectId ?? event.folderId,
    minute: Math.floor(minutesInto(day, event.happenedAt)),
    title: event.title,
    place: placeOf(name, path),
    source: event.source === "commits" ? ("commits" as const) : ("claude_code" as const),
  }));
  return sessionsFrom(events, taken, { ...RULES, day: minutesInto(day, day.end) }).map((stretch) => ({
    ...stretch,
    projectId: noProject.has(stretch.projectId) ? null : stretch.projectId,
  }));
}

/** What to call each folder. Two with the same name get the folder they are in as well, such as "marsh/web". */
function placesIn(rows: { name: string | null; path: string | null }[]) {
  const paths = new Map<string, Set<string>>();
  for (const { name, path } of rows) if (name && path) paths.set(name, (paths.get(name) ?? new Set()).add(path));
  return (name: string | null, path: string | null): string => {
    if (!name || !path || paths.get(name)?.size === 1) return name ?? "";
    const parent = path.split(/[\\/]/).filter(Boolean).at(-2);
    return parent ? `${parent}/${name}` : name;
  };
}

/** One with the same start and end as before keeps its id, so an open page can still accept it. */
async function replaceUndecided(tx: Tx, date: string, day: Day, stretches: Stretch[]): Promise<void> {
  const instant = (minutes: number) => new Date(day.start.getTime() + minutes * 60_000);
  const kept: string[] = [];
  for (const { start, end, projectId, source, label, note } of stretches) {
    const draft = { projectId, workDate: date, source, sourceLabel: label, note };
    const saved = await tx
      .insert(suggestions)
      .values({ ...draft, startedAt: instant(start), endedAt: instant(end) })
      .onConflictDoUpdate({ target: [suggestions.startedAt, suggestions.endedAt], set: draft })
      .returning({ id: suggestions.id });
    kept.push(...saved.map(({ id }) => id));
  }
  await tx
    .delete(suggestions)
    .where(and(eq(suggestions.workDate, date), isNull(suggestions.decision), notInArray(suggestions.id, kept)));
}
