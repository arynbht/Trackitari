import { and, eq, gte, inArray, lt } from "drizzle-orm";
import { projectNamed, type Meeting } from "@/domain/calendar";
import type { SeenCommit, SeenSession } from "@/native/native";
import type { Tx } from "./db";
import type { Me } from "./me";
import { activity, calendars, folders, suggestions } from "./schema";
import { suggestDays } from "./suggest";
import { openProjects } from "./time";

/** As many characters of a title as `activity` holds. */
const LONGEST_TITLE = 500;

type Folder = typeof folders.$inferSelect;

/** Each of these returns how much was new or different, and suggests those days again. */
export async function keepCommits(tx: Tx, me: Me, folderId: string, commits: SeenCommit[], now: Date): Promise<number> {
  const [folder] = await tx.select().from(folders).where(eq(folders.id, folderId));
  // It may have been removed while it was being read.
  if (!folder) return 0;
  const kept: Date[] = [];
  const fresh = await notYetKept(
    tx,
    "commits",
    commits.map((commit) => ({ ...commit, externalId: commit.hash })),
  );
  for (const { externalId, at, title } of fresh) {
    const added = await tx
      .insert(activity)
      .values({
        source: "commits",
        externalId,
        happenedAt: new Date(at),
        title: title.slice(0, LONGEST_TITLE),
        folderId,
        projectId: folder.projectId,
      })
      .onConflictDoNothing()
      .returning({ happenedAt: activity.happenedAt });
    kept.push(...added.map((row) => row.happenedAt));
  }
  await suggestDays(tx, me, kept, now);
  return kept.length;
}

export async function keepSessions(tx: Tx, me: Me, marks: SeenSession[], now: Date): Promise<number> {
  const known = await tx.select().from(folders);
  const placed = marks.flatMap((mark) => {
    const [nearest, ...above] = foldersHolding(known, mark.folder);
    if (!nearest) return [];
    const seconds = Math.floor(mark.at / 1000);
    return [
      { nearest, above, seconds, at: mark.at, externalId: `${nearest.id}/${seconds}`, happenedAt: new Date(mark.at) },
    ];
  });
  await forgetFromAbove(tx, placed);
  const kept: Date[] = [];
  const fresh = await notYetKept(tx, "claude_code", placed);
  for (const { nearest, externalId, happenedAt } of fresh) {
    const added = await tx
      .insert(activity)
      .values({
        source: "claude_code",
        externalId,
        happenedAt,
        title: "",
        folderId: nearest.id,
        projectId: nearest.projectId,
      })
      .onConflictDoNothing()
      .returning({ happenedAt: activity.happenedAt });
    kept.push(...added.map((row) => row.happenedAt));
  }
  await suggestDays(tx, me, kept, now);
  return kept.length;
}

/**
 * The ones that aren't kept yet, found in one go: the same two weeks are read every few minutes, and
 * trying to add each of them again would hold up the screens.
 */
async function notYetKept<T extends { externalId: string; at: number }>(
  tx: Tx,
  source: "commits" | "claude_code",
  found: T[],
): Promise<T[]> {
  const oldest = new Date(found.reduce((least, { at }) => Math.min(least, at), Date.now()));
  const rows = await tx
    .select({ id: activity.externalId })
    .from(activity)
    .where(and(eq(activity.source, source), gte(activity.happenedAt, oldest)));
  const known = new Set(rows.map((row) => row.id));
  return found.filter(({ externalId }) => !known.has(externalId));
}

/** A path as it is compared. Windows takes either slash and doesn't mind capitals. */
function comparable(path: string): string {
  const slashed = path.replaceAll("\\", "/").replace(/\/+$/, "");
  return /^([a-z]:|\/\/)/i.test(slashed) ? slashed.toLowerCase() : slashed;
}

/** The folder a path is in and any known folders around that one, the nearest first. */
function foldersHolding(known: Folder[], path: string): Folder[] {
  const inside = `${comparable(path)}/`;
  return known
    .filter((folder) => inside.startsWith(`${comparable(folder.path)}/`))
    .sort((a, b) => comparable(b.path).length - comparable(a.path).length);
}

/** A session kept before a nearer folder was added would otherwise be there twice. */
async function forgetFromAbove(tx: Tx, placed: { above: Folder[]; seconds: number; externalId: string }[]) {
  const staying = new Set(placed.map(({ externalId }) => externalId));
  const outer = placed
    .flatMap(({ above, seconds }) => above.map((folder) => `${folder.id}/${seconds}`))
    .filter((externalId) => !staying.has(externalId));
  if (!outer.length) return;
  await tx.delete(activity).where(and(eq(activity.source, "claude_code"), inArray(activity.externalId, outer)));
}

/**
 * Only meetings that name a client. One of this calendar's in the window that isn't among them goes.
 * One first read before it ended is suggested by a later read, and that suggestion counts as new.
 */
export async function keepMeetings(
  tx: Tx,
  me: Me,
  calendarId: string,
  meetings: Meeting[],
  window: { from: Date; to: Date },
  now: Date,
): Promise<number> {
  const [calendar] = await tx.select({ id: calendars.id }).from(calendars).where(eq(calendars.id, calendarId));
  if (!calendar) return 0;
  const named = await namingAClient(tx, calendarId, meetings);
  const before = await tx.select().from(activity).where(eq(activity.calendarId, calendarId));
  const days: Date[] = [];
  let changes = 0;
  const changed = (...rows: { happenedAt: Date; endedAt: Date | null }[]) => {
    changes += 1;
    // A meeting past midnight takes time from the next day too.
    days.push(...rows.flatMap(({ happenedAt, endedAt }) => [happenedAt, endedAt ?? happenedAt]));
  };
  for (const meeting of named.values()) {
    const old = before.find((row) => row.externalId === meeting.externalId);
    if (old && sameMeeting(old, meeting)) {
      if (meeting.endedAt <= now) days.push(meeting.happenedAt, meeting.endedAt);
      continue;
    }
    await tx
      .insert(activity)
      .values(meeting)
      .onConflictDoUpdate({ target: [activity.source, activity.externalId], set: meeting });
    changed(meeting, ...(old ? [old] : []));
  }
  for (const gone of await goneFrom(tx, calendarId, window, named)) {
    await tx.delete(activity).where(eq(activity.id, gone.id));
    changed(gone);
  }
  const appeared = await suggestAndCount(tx, me, days, now);
  return Math.max(changes, appeared);
}

/** Does `suggestDays` and returns how many suggestions weren't there before. */
async function suggestAndCount(tx: Tx, me: Me, moments: Date[], now: Date): Promise<number> {
  const ids = async () => (await tx.select({ id: suggestions.id }).from(suggestions)).map((row) => row.id);
  const before = new Set(await ids());
  await suggestDays(tx, me, moments, now);
  return (await ids()).filter((id) => !before.has(id)).length;
}

/** The meetings that name a client, as rows of `activity`, by their `externalId`. */
async function namingAClient(tx: Tx, calendarId: string, meetings: Meeting[]) {
  const open = await openProjects(tx);
  const rows = meetings.flatMap(({ id, title, start, end }) => {
    const project = projectNamed(title, open);
    if (!project) return [];
    return [
      {
        source: "calendar" as const,
        externalId: `${calendarId}/${id}`,
        happenedAt: start,
        endedAt: end,
        title: title.slice(0, LONGEST_TITLE),
        calendarId,
        projectId: project.id,
      },
    ];
  });
  return new Map(rows.map((row) => [row.externalId, row]));
}

type Named = Awaited<ReturnType<typeof namingAClient>>;

function sameMeeting(old: typeof activity.$inferSelect, now: typeof activity.$inferInsert): boolean {
  return (
    old.happenedAt.getTime() === now.happenedAt.getTime() &&
    old.endedAt?.getTime() === now.endedAt?.getTime() &&
    old.title === now.title &&
    old.projectId === now.projectId
  );
}

async function goneFrom(tx: Tx, calendarId: string, window: { from: Date; to: Date }, named: Named) {
  const inWindow = await tx
    .select()
    .from(activity)
    .where(
      and(
        eq(activity.calendarId, calendarId),
        gte(activity.happenedAt, window.from),
        lt(activity.happenedAt, window.to),
      ),
    );
  return inWindow.filter((row) => !named.has(row.externalId));
}
