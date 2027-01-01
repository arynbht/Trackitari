import { and, asc, count, eq, isNull, max } from "drizzle-orm";
import { localDate, minuteOfDay } from "@/domain/time";
import type { Tx } from "./db";
import type { Me } from "./me";
import { saveProject } from "./projects";
import { Refusal } from "./refusal";
import { activity, calendars, folders, projects } from "./schema";
import { suggestDays } from "./suggest";

/** Who a folder's work is for: a project, a client, not for a client, or nobody has said. */
export type FolderFor = { projectId: string } | { clientId: string } | "none" | null;

/** A folder that is there already stays as it is. */
export async function addFolder(tx: Tx, { path, name }: { path: string; name: string }): Promise<string> {
  const [there] = await tx.select({ id: folders.id }).from(folders).where(eq(folders.path, path));
  if (there) return there.id;
  if (path.length > 1000) throw new Refusal("That folder's path is too long to keep.");
  const [added] = await tx
    .insert(folders)
    .values({ path, name: (name.trim() || path).slice(0, 160) })
    .returning({ id: folders.id });
  if (!added) throw new Error("The folder was not saved");
  return added.id;
}

/** What was seen in the folder moves with it. Time already added stays where it is. */
export async function assignFolder(tx: Tx, me: Me, id: string, to: FolderFor, now: Date): Promise<void> {
  const [folder] = await tx.select({ name: folders.name }).from(folders).where(eq(folders.id, id));
  if (!folder) throw new Refusal("That folder isn't there any more.");
  const projectId = await projectFor(tx, to, folder.name);
  await tx
    .update(folders)
    .set({ projectId, notForAClient: to === "none" })
    .where(eq(folders.id, id));
  const moved = await tx
    .update(activity)
    .set({ projectId })
    .where(eq(activity.folderId, id))
    .returning({ happenedAt: activity.happenedAt });
  await suggestDays(
    tx,
    me,
    moved.map((row) => row.happenedAt),
    now,
  );
}

/** A client means their one open project. One with none gets a project named after the folder. */
async function projectFor(tx: Tx, to: FolderFor, folderName: string): Promise<string | null> {
  if (to === null || to === "none") return null;
  if ("projectId" in to) return to.projectId;
  const { clientId } = to;
  const [open, another] = await tx
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.clientId, clientId), isNull(projects.archivedAt)));
  if (another) throw new Refusal("Choose which of their projects it is for.");
  if (open) return open.id;
  const details = { rateCents: null, budgetMinutes: null, billable: true };
  return saveProject(tx, { id: null, clientId, name: folderName, ...details });
}

export async function removeFolder(tx: Tx, me: Me, id: string, now: Date): Promise<void> {
  const seen = await tx.select({ happenedAt: activity.happenedAt }).from(activity).where(eq(activity.folderId, id));
  await tx.delete(folders).where(eq(folders.id, id));
  await suggestDays(
    tx,
    me,
    seen.map((row) => row.happenedAt),
    now,
  );
}

const NOT_AN_ADDRESS = "Paste the whole address, starting with https:// or webcal://.";

/** The address as it is kept, and read: calendar programs hand out `webcal:` for `https:`. What is wrong with one is said without repeating it. */
export function calendarAddress(typed: string): string {
  const address = typed.trim().replace(/^webcals?:/i, "https:");
  if (!/^https:\/\/[^/\s]\S*$/i.test(address) || !URL.canParse(address)) throw new Refusal(NOT_AN_ADDRESS);
  const { href } = new URL(address);
  if (href.length > 2000) throw new Refusal("That address is too long to keep.");
  return href;
}

export async function addCalendar(tx: Tx, typed: { name: string; address: string }): Promise<string> {
  const name = typed.name.trim();
  if (!name) throw new Refusal("Give the calendar a name.");
  if (name.length > 160) throw new Refusal("That name is too long.");
  const address = calendarAddress(typed.address);
  const [there] = await tx.select({ id: calendars.id }).from(calendars).where(eq(calendars.address, address));
  if (there) throw new Refusal("You already added that calendar.");
  const [added] = await tx.insert(calendars).values({ name, address }).returning({ id: calendars.id });
  if (!added) throw new Error("The calendar was not saved");
  return added.id;
}

export async function removeCalendar(tx: Tx, me: Me, id: string, now: Date): Promise<void> {
  const meetings = await tx
    .select({ happenedAt: activity.happenedAt, endedAt: activity.endedAt })
    .from(activity)
    .where(eq(activity.calendarId, id));
  await tx.delete(calendars).where(eq(calendars.id, id));
  const moments = meetings.flatMap(({ happenedAt, endedAt }) => [happenedAt, endedAt ?? happenedAt]);
  await suggestDays(tx, me, moments, now);
}

export type FolderRow = {
  id: string;
  name: string;
  path: string;
  projectId: string | null;
  clientId: string | null;
  notForAClient: boolean;
  readAt: Date | null;
  problem: string;
  /** The newest commit the app has kept, on the person's own clock. */
  lastCommit: { date: string; minute: number } | null;
  /** Commits that can't be billed until someone says who the folder is for. */
  waiting: number;
};

export type CalendarRow = { id: string; name: string; readAt: Date | null; problem: string };

/** `today` is the person's own day, to say how long ago a commit was. */
export type ToolsList = { today: string; folders: FolderRow[]; calendars: CalendarRow[] };

export async function toolsList(tx: Tx, me: Me, now: Date): Promise<ToolsList> {
  return {
    today: localDate(now, me.timezone),
    folders: await folderRows(tx, me),
    // Only these columns: the address is a secret.
    calendars: await tx
      .select({ id: calendars.id, name: calendars.name, readAt: calendars.readAt, problem: calendars.problem })
      .from(calendars)
      .orderBy(asc(calendars.name)),
  };
}

async function folderRows(tx: Tx, me: Me): Promise<FolderRow[]> {
  const rows = await tx
    .select({
      id: folders.id,
      name: folders.name,
      path: folders.path,
      projectId: folders.projectId,
      clientId: projects.clientId,
      notForAClient: folders.notForAClient,
      readAt: folders.readAt,
      problem: folders.problem,
    })
    .from(folders)
    .leftJoin(projects, eq(projects.id, folders.projectId))
    .orderBy(asc(folders.name), asc(folders.path));
  const commits = await tx
    .select({ folderId: activity.folderId, count: count(), last: max(activity.happenedAt) })
    .from(activity)
    .where(eq(activity.source, "commits"))
    .groupBy(activity.folderId);
  return rows.map((folder) => {
    const seen = commits.find(({ folderId }) => folderId === folder.id);
    const last = seen?.last;
    return {
      ...folder,
      lastCommit: last ? { date: localDate(last, me.timezone), minute: minuteOfDay(last, me.timezone) } : null,
      waiting: folder.projectId || folder.notForAClient ? 0 : (seen?.count ?? 0),
    };
  });
}
