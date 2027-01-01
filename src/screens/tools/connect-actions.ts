import { z } from "zod";
import type { Tx } from "@/data/db";
import type { Me } from "@/data/me";
import { messageFrom, report, type Result } from "@/data/refusal";
import { loadSettings, saveSettings } from "@/data/settings";
import { addCalendar, removeCalendar, toolsList } from "@/data/tools";
import { meetingsLeft, sessionsToday } from "@/data/tools-today";
import { action, app, changed, read } from "@/ui/app";
import { fillDayAnew } from "@/work/fill-day";
import { readMeetings } from "@/work/read-calendar";

const WEEK_MS = 7 * 86_400_000;
const CANT_READ = "This calendar couldn't be read. Check that you copied the whole address.";
const CANT_ADD = "That didn't save. Nothing was changed. Try again.";

export async function loadCalendars(tx: Tx, me: Me, now: Date) {
  const { calendars } = await toolsList(tx, me, now);
  const left = await meetingsLeft(tx, me, now);
  return { calendars: calendars.map((row) => ({ ...row, left: left.get(row.id) ?? 0 })), timezone: me.timezone };
}

export const loadSessions = async (tx: Tx, me: Me, now: Date) => ({
  on: (await loadSettings(tx)).claudeCode,
  places: await sessionsToday(tx, me, now),
});

async function fillNow(): Promise<void> {
  await fillDayAnew(app(), readMeetings);
  // Also when nothing new was kept: a calendar's row says when it was read.
  changed();
}

const fillInBackground = () => void fillNow().catch(report);

const saveClaudeCode = action(z.boolean(), (tx, _me, claudeCode) => saveSettings(tx, { claudeCode }));

export async function setClaudeCode(on: boolean): Promise<Result<void>> {
  const saved = await saveClaudeCode(on);
  if (saved.ok && on) fillInBackground();
  return saved;
}

const typedCalendar = z.object({ name: z.string(), address: z.string() });

export type TypedCalendar = z.infer<typeof typedCalendar>;

/** Drizzle's error quotes what it was writing, address and all, so only SQLite's own is passed on. */
function withoutWhatWasTyped(error: unknown): never {
  throw error instanceof Error && error.cause ? error.cause : error;
}

const saveCalendar = action(typedCalendar, (tx, _me, typed) => addCalendar(tx, typed).catch(withoutWhatWasTyped));

class OnlyTrying extends Error {}

/** What `addCalendar` would refuse, found before anything is fetched. Nothing is saved. */
function whyItCantBeKept(typed: TypedCalendar): Promise<string | null> {
  return app()
    .store.write(async (tx) => {
      await addCalendar(tx, typed).catch(withoutWhatWasTyped);
      throw new OnlyTrying();
    })
    .catch((error: unknown) => {
      if (error instanceof OnlyTrying) return null;
      const said = messageFrom(error);
      if (!said) report(error);
      return said ?? CANT_ADD;
    });
}

/** Whether a sentence repeats any of the address: whoever has that can read the calendar. */
function repeatsAddress(said: string, address: string): boolean {
  const { pathname, search, searchParams } = new URL(address);
  const parts = [...pathname.split("/"), ...searchParams.values()];
  // A short plain word such as "calendar" is in every service's address and gives nothing away.
  const secrets = parts.filter((part) => part.length >= 12 || (part.length >= 6 && /[^a-z]/i.test(part)));
  const whole = [pathname, search].filter((part) => part.length > 1);
  return said.includes("://") || [...whole, ...secrets].some((secret) => said.includes(secret));
}

async function whyItCantBeRead(address: string): Promise<string | null> {
  try {
    const ics = await app().calendar(address);
    const timezone = await read(async (_tx, me) => me.timezone);
    const now = app().now();
    await readMeetings(ics, now, new Date(now.getTime() + WEEK_MS), timezone);
    return null;
  } catch (error) {
    const said = messageFrom(error);
    const why = said && !repeatsAddress(said, address) ? said : CANT_READ;
    // Never the error itself: it may hold the address.
    console.error(`A calendar couldn't be read: ${why}`);
    return why;
  }
}

/** As `addCalendar` keeps it: the reader doesn't take `webcal:`. */
const asFetched = (typed: string) => new URL(typed.trim().replace(/^webcal:/i, "https:")).href;

/** Keeps a calendar once it has been read. `closed` says the person stopped waiting. */
export async function connectCalendar(typed: TypedCalendar, closed: AbortSignal): Promise<Result<unknown>> {
  const problem = (await whyItCantBeKept(typed)) ?? (await whyItCantBeRead(asFetched(typed.address)));
  if (problem) return { ok: false, error: problem };
  if (closed.aborted) return { ok: false, error: "" };
  const saved = await saveCalendar(typed);
  if (saved.ok) fillInBackground();
  return saved;
}

export const forgetCalendar = action(z.string(), (tx, me, id, now) => removeCalendar(tx, me, id, now));
