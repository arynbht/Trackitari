import "server-only";
import { and, eq, isNotNull, isNull, lt, or } from "drizzle-orm";
import { asService } from "@/db/client";
import { calendarFeeds, repos } from "@/db/schema";
import { syncCalendar } from "./calendar";
import { env } from "./env";
import { catchUp } from "./github/sync";
import type { Member } from "./member";

const MINUTE = 60_000;

/**
 * Reads whatever hasn't been read for a while. It runs after Today has been sent, so nobody waits
 * for it, and the next look at the page has what it found.
 */
export async function freshen(member: Member, now: Date): Promise<void> {
  if (env.demo) return;
  const before = (minutes: number) => new Date(now.getTime() - minutes * MINUTE);
  const { calendar, github } = await asService(async (tx) => ({
    // Marked as tried before it is read, so two visits at once, or one after a failure, don't read it again.
    calendar: await tx
      .update(calendarFeeds)
      .set({ triedAt: now })
      .where(
        and(
          eq(calendarFeeds.workspaceId, member.workspaceId),
          eq(calendarFeeds.userId, member.userId),
          or(isNull(calendarFeeds.lastSyncedAt), lt(calendarFeeds.lastSyncedAt, before(15))),
          or(isNull(calendarFeeds.triedAt), lt(calendarFeeds.triedAt, before(15))),
        ),
      )
      .returning({ user: calendarFeeds.userId }),
    github: await tx
      .select({ id: repos.id })
      .from(repos)
      .where(
        and(
          eq(repos.workspaceId, member.workspaceId),
          isNotNull(repos.installationId),
          or(isNull(repos.lastSyncedAt), lt(repos.lastSyncedAt, before(60))),
        ),
      )
      .limit(1),
  }));
  if (calendar.length) await syncCalendar(member, now);
  if (github.length && env.github) await catchUp(member.workspaceId, now);
}
