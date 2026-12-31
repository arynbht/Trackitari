import "server-only";
import { and, asc, eq, gte, inArray, isNotNull, isNull, lt, lte, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { activityEvents, projects, repos, suggestions } from "@/db/schema";
import { sessionsFrom, type Commit, type Span, type Stretch } from "@/domain/sessions";
import { addDays, instantAt, localDate, minuteOfDay } from "@/domain/time";
import { daysOf } from "./days";
import type { Member } from "./member";

const RULES = { gap: 90, lead: 30 };
const TITLE_LENGTH = 500;

/** Saves events once, however often they are sent. Returns when the new ones happened. */
export async function recordEvents(tx: Db, events: (typeof activityEvents.$inferInsert)[]): Promise<Date[]> {
  if (!events.length) return [];
  const added = await tx
    .insert(activityEvents)
    .values(events.map((event) => ({ ...event, title: event.title.slice(0, TITLE_LENGTH) })))
    .onConflictDoNothing()
    .returning({ happenedAt: activityEvents.happenedAt });
  return added.map((event) => event.happenedAt);
}

/** Replaces the day's undecided drafts with what its commits say now. What was decided stays. */
export async function suggestDay(tx: Db, member: Member, date: string, now: Date): Promise<void> {
  const taken = [...(await loggedSpans(tx, member, date, now)), ...(await decidedSpans(tx, member, date))];
  // A meeting says exactly when it was, so it goes first and commits fill in around it.
  const meetings = (await meetingsOn(tx, member, date, now)).filter(
    (meeting) => !taken.some((span) => span.start < meeting.end && meeting.start < span.end),
  );
  const drafts = [...meetings, ...sessionsFrom(await commitsOn(tx, member, date), [...taken, ...meetings], RULES)]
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
  await replaceDrafts(tx, member, date, drafts);
}

/** Drafts each day something new happened on. */
export async function suggestDays(tx: Db, member: Member, at: Date[], now: Date): Promise<void> {
  const days = new Set(at.map((moment) => localDate(moment, member.timezone)));
  for (const day of days) await suggestDay(tx, member, day, now);
}

/** Drafts that are still right keep their id, so a page that is open can still accept them. */
async function replaceDrafts(tx: Db, member: Member, date: string, drafts: (typeof suggestions.$inferInsert)[]) {
  const undecided = await tx
    .select({ id: suggestions.id, startedAt: suggestions.startedAt, endedAt: suggestions.endedAt })
    .from(suggestions)
    .where(and(mineOn(member, date), isNull(suggestions.decision)));
  const wrong = undecided.filter(
    (old) =>
      !drafts.some(
        (draft) =>
          draft.startedAt.getTime() === old.startedAt.getTime() && draft.endedAt.getTime() === old.endedAt.getTime(),
      ),
  );
  if (wrong.length)
    await tx.delete(suggestions).where(
      inArray(
        suggestions.id,
        wrong.map((old) => old.id),
      ),
    );
  if (!drafts.length) return;
  await tx
    .insert(suggestions)
    .values(drafts)
    .onConflictDoUpdate({
      target: [suggestions.userId, suggestions.startedAt, suggestions.endedAt],
      set: {
        projectId: sql`excluded.project_id`,
        note: sql`case when ${suggestions.noteWritten} then ${suggestions.note} else excluded.note end`,
        source: sql`excluded.source`,
        sourceLabel: sql`excluded.source_label`,
      },
      setWhere: and(isNull(suggestions.decision), eq(suggestions.workspaceId, member.workspaceId)),
    });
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

/** Meetings that are over. The first of two at once is kept. */
async function meetingsOn(tx: Db, member: Member, date: string, now: Date): Promise<Stretch[]> {
  const rows = await tx
    .select()
    .from(activityEvents)
    .where(
      and(
        eq(activityEvents.workspaceId, member.workspaceId),
        eq(activityEvents.userId, member.userId),
        eq(activityEvents.source, "calendar"),
        gte(activityEvents.happenedAt, instantAt(date, 0, member.timezone)),
        lt(activityEvents.happenedAt, instantAt(addDays(date, 1), 0, member.timezone)),
        lte(activityEvents.endedAt, now),
      ),
    )
    .orderBy(asc(activityEvents.happenedAt), asc(activityEvents.externalId));
  const meetings: Stretch[] = [];
  for (const { projectId, happenedAt, endedAt, title } of rows) {
    if (!endedAt) continue;
    const start = minuteOfDay(happenedAt, member.timezone);
    const end = start + Math.round((endedAt.getTime() - happenedAt.getTime()) / 60_000);
    if ((meetings.at(-1)?.end ?? 0) > start) continue;
    meetings.push({ projectId, start, end, source: "calendar", label: "From your calendar", note: title });
  }
  return meetings;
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
