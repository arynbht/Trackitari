import "server-only";
import { and, asc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { calendarFeeds, clients, profiles, projects, repos, timeEntries } from "@/db/schema";
import { devicesOf } from "./devices";
import type { Member } from "./member";

const FOUND = ["github", "claude_code", "calendar"] as const;

/** What fills in this person's days, and how much of this month came from each. */
export async function connectionsOf(tx: Db, member: Member, monthStart: string) {
  const [me] = await tx
    .select({ githubLogin: profiles.githubLogin })
    .from(profiles)
    .where(eq(profiles.id, member.userId));
  const linked = await tx
    .select({
      fullName: repos.fullName,
      clientName: clients.name,
      color: clients.color,
      installationId: repos.installationId,
      lastSyncedAt: repos.lastSyncedAt,
    })
    .from(repos)
    .innerJoin(projects, eq(projects.id, repos.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .where(eq(repos.workspaceId, member.workspaceId))
    .orderBy(asc(repos.fullName));
  const [feed] = await tx
    .select({ url: calendarFeeds.url, lastSyncedAt: calendarFeeds.lastSyncedAt, problem: calendarFeeds.problem })
    .from(calendarFeeds)
    .where(and(eq(calendarFeeds.workspaceId, member.workspaceId), eq(calendarFeeds.userId, member.userId)));
  const minutes = await tx
    .select({ source: timeEntries.source, minutes: sql<number>`sum(${timeEntries.minutes})`.mapWith(Number) })
    .from(timeEntries)
    .where(
      and(
        eq(timeEntries.workspaceId, member.workspaceId),
        eq(timeEntries.userId, member.userId),
        gte(timeEntries.workDate, monthStart),
        isNotNull(timeEntries.minutes),
        inArray(timeEntries.source, [...FOUND]),
      ),
    )
    .groupBy(timeEntries.source);
  const from = (source: (typeof FOUND)[number]) => minutes.find((row) => row.source === source)?.minutes ?? 0;
  return {
    githubLogin: me?.githubLogin ?? "",
    repos: linked.map(({ installationId, ...repo }) => ({ ...repo, connected: installationId !== null })),
    // The address opens the calendar to anyone, so the page only gets the name of the service.
    calendar: feed
      ? { host: new URL(feed.url).hostname, lastSyncedAt: feed.lastSyncedAt, problem: feed.problem }
      : null,
    devices: await devicesOf(tx, member),
    minutes: { github: from("github"), calendar: from("calendar"), claudeCode: from("claude_code") },
  };
}
