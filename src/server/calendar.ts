import "server-only";
import { and, eq, gte, inArray, lt } from "drizzle-orm";
import { asService, type Db } from "@/db/client";
import { activityEvents, calendarFeeds } from "@/db/schema";
import { projectNamed, type Meeting } from "@/domain/calendar";
import { Refusal } from "./action";
import { suggestDays } from "./activity";
import { logFailure } from "./log";
import type { Member } from "./member";
import { readCalendar } from "./read-calendar";
import { openProjects } from "./time";

const A_DAY = 24 * 60 * 60_000;
const BACK = 14 * A_DAY;
const AHEAD = 7 * A_DAY;
const LARGEST = 5_000_000;

/** Only these are ever read, so a pasted address can't point the server at something private. */
const HOSTS = ["calendar.google.com", "outlook.live.com", "outlook.office.com", "outlook.office365.com"];
const ICLOUD = ".icloud.com";

/** The address of a calendar, as it will be read. Refuses anything that isn't one of the known services. */
export function feedAddress(typed: string): string {
  const url = URL.parse(typed.trim().replace(/^webcal:/i, "https:"));
  if (!url || url.protocol !== "https:") {
    throw new Refusal("Paste the whole address. It starts with https:// or webcal:// and usually ends in .ics.");
  }
  const known = HOSTS.includes(url.hostname) || url.hostname.endsWith(ICLOUD);
  if (!known || url.port || url.username || url.password) {
    throw new Refusal("Trackitari can read calendars from Google, Outlook and iCloud.");
  }
  return url.href;
}

export async function saveFeed(tx: Db, member: Member, typed: string): Promise<void> {
  const fresh = { url: feedAddress(typed), lastSyncedAt: null, triedAt: null, problem: "" };
  await tx
    .insert(calendarFeeds)
    .values({ workspaceId: member.workspaceId, userId: member.userId, ...fresh })
    .onConflictDoUpdate({ target: [calendarFeeds.workspaceId, calendarFeeds.userId], set: fresh });
}

/** Forgets the address and the meetings it brought. Time already added stays. */
export async function removeFeed(tx: Db, member: Member): Promise<void> {
  await tx
    .delete(calendarFeeds)
    .where(and(eq(calendarFeeds.workspaceId, member.workspaceId), eq(calendarFeeds.userId, member.userId)));
  await tx.delete(activityEvents).where(meetingsOf(member));
}

const meetingsOf = (member: Member) =>
  and(
    eq(activityEvents.workspaceId, member.workspaceId),
    eq(activityEvents.userId, member.userId),
    eq(activityEvents.source, "calendar"),
  );

async function download(url: string): Promise<string> {
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`The calendar answered ${response.status}`);
  const decoder = new TextDecoder();
  let text = "";
  for await (const part of response.body ?? []) {
    text += decoder.decode(part, { stream: true });
    if (text.length > LARGEST) throw new Error("The calendar is too large");
  }
  return text;
}

const windowAt = (now: Date) => ({ from: new Date(now.getTime() - BACK), to: new Date(now.getTime() + AHEAD) });

/** The meetings around now in the text of a calendar. */
export const meetingsAround = (now: Date, ics: string, { timezone }: Member): Promise<Meeting[]> =>
  readCalendar({ ics, ...windowAt(now), timezone });

/**
 * Keeps the meetings that name one of the workspace's clients, and only those: the rest of
 * someone's calendar is nobody's business. Meetings that moved or went away are updated.
 */
export async function takeMeetings(tx: Db, member: Member, found: Meeting[], now: Date): Promise<void> {
  const { from, to } = windowAt(now);
  const projects = await openProjects(tx, member);
  const meetings = found.flatMap(({ id, title, start, end }) => {
    const project = projectNamed(title, projects);
    if (!project) return [];
    return [
      {
        projectId: project.id,
        externalId: id.slice(0, 500),
        happenedAt: start,
        endedAt: end,
        title: title.slice(0, 500),
      },
    ];
  });
  const inWindow = and(meetingsOf(member), gte(activityEvents.happenedAt, from), lt(activityEvents.happenedAt, to));
  const before = await tx.select().from(activityEvents).where(inWindow);
  const same = (row: (typeof before)[number]) =>
    meetings.some(
      (meeting) =>
        meeting.externalId === row.externalId &&
        meeting.projectId === row.projectId &&
        meeting.title === row.title &&
        meeting.happenedAt.getTime() === row.happenedAt.getTime() &&
        meeting.endedAt.getTime() === row.endedAt?.getTime(),
    );
  const gone = before.filter((row) => !same(row));
  if (gone.length)
    await tx.delete(activityEvents).where(
      inArray(
        activityEvents.id,
        gone.map((row) => row.id),
      ),
    );
  const added = meetings.length
    ? await tx
        .insert(activityEvents)
        .values(
          meetings.map((meeting) => ({
            workspaceId: member.workspaceId,
            userId: member.userId,
            source: "calendar" as const,
            ...meeting,
          })),
        )
        .onConflictDoNothing()
        .returning({ happenedAt: activityEvents.happenedAt })
    : [];
  // Today and yesterday are always drafted again: a meeting that was still to come may be over now.
  const changed = [...gone, ...added].map((row) => row.happenedAt).filter((at) => at <= now);
  await suggestDays(tx, member, [...changed, now, new Date(now.getTime() - A_DAY)], now);
}

/** Reads one person's calendar. Returns false when it couldn't be read, and says so on their page. */
export async function syncCalendar(member: Member, now: Date): Promise<boolean> {
  const mine = and(eq(calendarFeeds.workspaceId, member.workspaceId), eq(calendarFeeds.userId, member.userId));
  const [feed] = await asService((tx) => tx.select({ url: calendarFeeds.url }).from(calendarFeeds).where(mine));
  if (!feed) return true;
  try {
    // Checked again, because a person can write to their own row without going through the app.
    const ics = await download(feedAddress(feed.url));
    const meetings = await meetingsAround(now, ics, member);
    await asService(async (tx) => {
      await takeMeetings(tx, member, meetings, now);
      await tx.update(calendarFeeds).set({ lastSyncedAt: now, problem: "" }).where(mine);
    });
    return true;
  } catch (error) {
    logFailure("Reading a calendar failed", error);
    const problem = "It couldn't be read last time. If this keeps happening, paste the address again.";
    await asService((tx) => tx.update(calendarFeeds).set({ problem }).where(mine));
    return false;
  }
}
