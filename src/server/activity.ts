import "server-only";
import { and, asc, eq, gte, inArray, isNotNull, isNull, lt } from "drizzle-orm";
import type { Db } from "@/db/client";
import { activityEvents, projects, repos, suggestions } from "@/db/schema";
import { sessionsFrom, type Commit, type Span } from "@/domain/sessions";
import { addDays, instantAt, minuteOfDay } from "@/domain/time";
import { daysOf } from "./days";
import type { Member } from "./member";

const RULES = { gap: 90, lead: 30 };
const TITLE_LENGTH = 500;

/** Saves events once, however often they are sent. */
export async function recordEvents(tx: Db, events: (typeof activityEvents.$inferInsert)[]): Promise<void> {
  if (!events.length) return;
  await tx
    .insert(activityEvents)
    .values(events.map((event) => ({ ...event, title: event.title.slice(0, TITLE_LENGTH) })))
    .onConflictDoNothing();
}

/** Replaces the day's undecided drafts with what its commits say now. What was decided stays. */
export async function suggestDay(tx: Db, member: Member, date: string, now: Date): Promise<void> {
  await tx.delete(suggestions).where(and(mineOn(member, date), isNull(suggestions.decision)));
  const taken = [...(await loggedSpans(tx, member, date, now)), ...(await decidedSpans(tx, member, date))];
  const drafts = sessionsFrom(await commitsOn(tx, member, date), taken, RULES)
    .map((stretch) => ({
      workspaceId: member.workspaceId,
      userId: member.userId,
      projectId: stretch.projectId,
      workDate: date,
      startedAt: instantAt(date, stretch.start, member.timezone),
      endedAt: instantAt(date, stretch.end, member.timezone),
      note: stretch.note,
      source: stretch.source,
      sourceLabel: stretch.label,
    }))
    // A stretch in the hour the clocks skip can end before it starts.
    .filter((draft) => draft.endedAt > draft.startedAt);
  if (drafts.length) await tx.insert(suggestions).values(drafts).onConflictDoNothing();
}

const mineOn = (member: Member, date: string) =>
  and(
    eq(suggestions.workspaceId, member.workspaceId),
    eq(suggestions.userId, member.userId),
    eq(suggestions.workDate, date),
  );

/** Time logged on the day, and what ran into it from the evening before. */
async function loggedSpans(tx: Db, member: Member, date: string, now: Date): Promise<Span[]> {
  const days = await daysOf(tx, member, addDays(date, -1), date, now);
  return days.flatMap((day) =>
    day.blocks.flatMap(({ kind, start, minutes }) => {
      if ((kind !== "done" && kind !== "running") || start === null) return [];
      const from = day.date === date ? start : start - 24 * 60;
      return [{ start: from, end: from + minutes }];
    }),
  );
}

async function decidedSpans(tx: Db, member: Member, date: string): Promise<Span[]> {
  const rows = await tx
    .select()
    .from(suggestions)
    .where(and(mineOn(member, date), isNotNull(suggestions.decision)));
  return rows.map((row) => ({
    start: minuteOfDay(row.startedAt, member.timezone),
    end: minuteOfDay(row.endedAt, member.timezone),
  }));
}

async function commitsOn(tx: Db, member: Member, date: string): Promise<Commit[]> {
  const rows = await tx
    .select({ event: activityEvents, projectName: projects.name })
    .from(activityEvents)
    .leftJoin(projects, eq(projects.id, activityEvents.projectId))
    .where(
      and(
        eq(activityEvents.workspaceId, member.workspaceId),
        eq(activityEvents.userId, member.userId),
        inArray(activityEvents.source, ["github", "claude_code"]),
        gte(activityEvents.happenedAt, instantAt(date, 0, member.timezone)),
        lt(activityEvents.happenedAt, instantAt(addDays(date, 1), 0, member.timezone)),
      ),
    )
    .orderBy(asc(activityEvents.happenedAt), asc(activityEvents.externalId));
  const repoName = await repoNames(tx, member);
  return rows.map(({ event, projectName }) => ({
    projectId: event.projectId,
    minute: minuteOfDay(event.happenedAt, member.timezone),
    title: event.title,
    place: (event.projectId && repoName.get(event.projectId)) || (projectName ?? ""),
    source: event.source as Commit["source"],
  }));
}

/** The repository's name for each project that has just one. With more, nobody knows which it was. */
async function repoNames(tx: Db, member: Member): Promise<Map<string, string>> {
  const rows = await tx.select().from(repos).where(eq(repos.workspaceId, member.workspaceId));
  return new Map(
    rows
      .filter((repo) => rows.filter((other) => other.projectId === repo.projectId).length === 1)
      .map((repo) => [repo.projectId, repo.fullName.slice(repo.fullName.indexOf("/") + 1)]),
  );
}
