import { asc, eq } from "drizzle-orm";
import type { Tx } from "@/data/db";
import { meOf, type Me } from "@/data/me";
import { messageFrom, report } from "@/data/refusal";
import { business, calendars, folders } from "@/data/schema";
import { keepCommits, keepMeetings, keepSessions } from "@/data/seen";
import type { Meeting } from "@/domain/calendar";
import type { Native } from "@/native/native";

const DAY_MS = 86_400_000;
const DAYS_BACK = 14;
/** Calendars only: meetings not yet held are kept, to be suggested once they are over. */
const DAYS_AHEAD = 7;

export type ReadMeetings = (ics: string, from: Date, to: Date, timezone: string) => Promise<Meeting[]>;

type Folder = { id: string; path: string };
type Calendar = { id: string; address: string };

let running: Promise<boolean> | null = null;

/**
 * Reads the tools and keeps what they hold. True when something new was kept. A call made while one
 * runs gets that one's answer.
 */
export function fillDay(native: Native, readMeetings: ReadMeetings): Promise<boolean> {
  running ??= readTools(native, readMeetings).finally(() => {
    running = null;
  });
  return running;
}

/** As `fillDay`, for a tool just connected: a run already under way listed the tools before it was. */
export async function fillDayAnew(native: Native, readMeetings: ReadMeetings): Promise<boolean> {
  // What went wrong in that run is its own caller's to say.
  await running?.catch(() => false);
  return fillDay(native, readMeetings);
}

/** One at a time. Only the saving is inside `store.write`, so the screens are never held up. */
async function readTools(native: Native, readMeetings: ReadMeetings): Promise<boolean> {
  const tools = await native.store.read(toolsToRead);
  const since = new Date(native.now().getTime() - DAYS_BACK * DAY_MS);
  let kept = 0;
  for (const folder of tools.folders) kept += await readFolder(native, folder, since);
  if (tools.claudeCode) kept += await readSessions(native, since);
  for (const calendar of tools.calendars) kept += await readCalendar(native, readMeetings, calendar, since);
  return kept > 0;
}

async function toolsToRead(tx: Tx) {
  const [mine] = await tx.select({ claudeCode: business.claudeCode }).from(business);
  return {
    claudeCode: mine?.claudeCode ?? false,
    folders: await tx
      .select({ id: folders.id, path: folders.path })
      .from(folders)
      .where(eq(folders.notForAClient, false))
      .orderBy(asc(folders.path)),
    calendars: await tx.select({ id: calendars.id, address: calendars.address }).from(calendars),
  };
}

/** Does one save, with the person's time zone as it is now. */
const save = <T>(native: Native, work: (tx: Tx, me: Me, now: Date) => Promise<T>) =>
  native.store.write(async (tx) => work(tx, await meOf(tx), native.now()));

async function readFolder(native: Native, { id, path }: Folder, since: Date): Promise<number> {
  const mark = (tx: Tx, result: { readAt?: Date; problem: string }) =>
    tx.update(folders).set(result).where(eq(folders.id, id));
  try {
    const commits = await native.commits(path, since);
    return await save(native, async (tx, me, now) => {
      const kept = await keepCommits(tx, me, id, commits, now);
      await mark(tx, { readAt: now, problem: "" });
      return kept;
    });
  } catch (error) {
    const said = messageFrom(error);
    if (!said) report(error);
    await save(native, async (tx) => {
      await mark(tx, { problem: said ?? "This folder couldn't be read." });
    });
    return 0;
  }
}

/** Claude Code has nowhere to show a problem, so one goes to the console. */
async function readSessions(native: Native, since: Date): Promise<number> {
  try {
    const marks = await native.sessions(since);
    return await save(native, (tx, me, now) => keepSessions(tx, me, marks, now));
  } catch (error) {
    report(error);
    return 0;
  }
}

async function readCalendar(
  native: Native,
  readMeetings: ReadMeetings,
  { id, address }: Calendar,
  from: Date,
): Promise<number> {
  const to = new Date(native.now().getTime() + DAYS_AHEAD * DAY_MS);
  const mark = (tx: Tx, result: { readAt?: Date; problem: string }) =>
    tx.update(calendars).set(result).where(eq(calendars.id, id));
  try {
    const ics = await native.calendar(address);
    const { timezone } = await native.store.read(meOf);
    const meetings = await readMeetings(ics, from, to, timezone);
    return await save(native, async (tx, me, now) => {
      const kept = await keepMeetings(tx, me, id, meetings, { from, to }, now);
      await mark(tx, { readAt: now, problem: "" });
      return kept;
    });
  } catch (error) {
    const problem = withoutAddress(messageFrom(error), address) ?? "This calendar couldn't be read.";
    // Never the error itself: it may hold the address.
    console.error(`A calendar couldn't be read: ${problem}`);
    await save(native, async (tx) => {
      await mark(tx, { problem });
    });
    return 0;
  }
}

/** The sentence, unless it repeats any of the address: whoever has that can read the calendar. */
function withoutAddress(said: string | null, address: string): string | null {
  const secret = new URL(address).pathname;
  return said?.includes("://") || (secret !== "/" && said?.includes(secret)) ? null : said;
}
