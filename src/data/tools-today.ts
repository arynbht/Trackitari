import { and, asc, count, eq, gt, gte, lt } from "drizzle-orm";
import { addDays, instantAt, localDate } from "@/domain/time";
import type { Tx } from "./db";
import type { Me } from "./me";
import { activity, folders } from "./schema";
import { RULES } from "./suggest";

const todayOf = (me: Me, now: Date) => {
  const today = localDate(now, me.timezone);
  return { start: instantAt(today, 0, me.timezone), end: instantAt(addDays(today, 1), 0, me.timezone) };
};

/** The folder of each of today's Claude Code sessions. A long enough quiet in a folder ends one. */
export async function sessionsToday(tx: Tx, me: Me, now: Date): Promise<string[]> {
  const { start, end } = todayOf(me, now);
  const marks = await tx
    .select({ folderId: activity.folderId, name: folders.name, at: activity.happenedAt })
    .from(activity)
    .leftJoin(folders, eq(folders.id, activity.folderId))
    .where(and(eq(activity.source, "claude_code"), gte(activity.happenedAt, start), lt(activity.happenedAt, end)))
    .orderBy(asc(activity.happenedAt));
  const last = new Map<string | null, Date>();
  const places: string[] = [];
  for (const { folderId, name, at } of marks) {
    const before = last.get(folderId);
    if (!before || at.getTime() - before.getTime() > RULES.gap * 60_000) places.push(name ?? "");
    last.set(folderId, at);
  }
  return places;
}

/** How many of today's meetings aren't over yet, by calendar. A calendar with none is left out. */
export async function meetingsLeft(tx: Tx, me: Me, now: Date): Promise<Map<string | null, number>> {
  const { end } = todayOf(me, now);
  const rows = await tx
    .select({ calendarId: activity.calendarId, left: count() })
    .from(activity)
    .where(and(eq(activity.source, "calendar"), gt(activity.endedAt, now), lt(activity.happenedAt, end)))
    .groupBy(activity.calendarId);
  return new Map(rows.map(({ calendarId, left }) => [calendarId, left]));
}
