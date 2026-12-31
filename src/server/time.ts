import "server-only";
import { and, asc, desc, eq, isNull, max, ne, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { clients, projects, suggestions, timeEntries } from "@/db/schema";
import { overlapWith } from "@/domain/day";
import type { QuickAddProject } from "@/domain/quick-add";
import { formatClock, instantAt, localDate, minuteOfDay } from "@/domain/time";
import { Refusal } from "./action";
import { daysOf } from "./days";
import type { Member } from "./member";

/** Projects time can go on, the last worked on first. Old time brought in today doesn't count as used today. */
export async function openProjects(tx: Db, member: Member): Promise<QuickAddProject[]> {
  const worked = max(timeEntries.workDate);
  const logged = max(timeEntries.createdAt);
  return tx
    .select({ id: projects.id, name: projects.name, clientId: clients.id, clientName: clients.name })
    .from(projects)
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(timeEntries, and(eq(timeEntries.projectId, projects.id), eq(timeEntries.userId, member.userId)))
    .where(and(eq(projects.workspaceId, member.workspaceId), isNull(projects.archivedAt), isNull(clients.archivedAt)))
    .groupBy(projects.id, clients.id)
    .orderBy(sql`${worked} desc nulls last`, sql`${logged} desc nulls last`, asc(clients.name), asc(projects.name));
}

export type EntryInput = {
  projectId: string;
  date: string;
  /** Minutes after midnight, or null when only the length is known. */
  start: number | null;
  minutes: number;
  note: string;
};

async function refuseOverlap(tx: Db, member: Member, input: EntryInput, now: Date, except?: string) {
  if (input.start === null) return;
  const [day] = await daysOf(tx, member, input.date, input.date, now);
  const other = overlapWith(day?.blocks ?? [], input.start, input.minutes, except);
  if (!other || other.start === null) return;
  const until = other.kind === "running" ? "now" : formatClock(other.start + other.minutes);
  throw new Refusal(`You already have ${other.clientName} from ${formatClock(other.start)} to ${until}.`);
}

const clockTimes = (member: Member, { date, start, minutes }: EntryInput) => {
  if (start === null) return { startedAt: null, endedAt: null };
  const startedAt = instantAt(date, start, member.timezone);
  return { startedAt, endedAt: new Date(startedAt.getTime() + minutes * 60_000) };
};

export async function addEntry(
  tx: Db,
  member: Member,
  input: EntryInput,
  now: Date,
  from: { source: (typeof timeEntries.$inferInsert)["source"]; label: string } = {
    source: "typed",
    label: "Typed by you",
  },
): Promise<string> {
  await refuseOverlap(tx, member, input, now);
  const [row] = await tx
    .insert(timeEntries)
    .values({
      workspaceId: member.workspaceId,
      userId: member.userId,
      projectId: input.projectId,
      workDate: input.date,
      minutes: input.minutes,
      note: input.note,
      source: from.source,
      sourceLabel: from.label,
      billable: sql`(select billable from public.projects where id = ${input.projectId})`,
      ...clockTimes(member, input),
    })
    .returning({ id: timeEntries.id });
  if (!row) throw new Error("The entry was not saved");
  return row.id;
}

export async function changeEntry(tx: Db, member: Member, id: string, input: EntryInput, now: Date): Promise<void> {
  await refuseOverlap(tx, member, input, now, id);
  const changed = await tx
    .update(timeEntries)
    .set({
      projectId: input.projectId,
      workDate: input.date,
      minutes: input.minutes,
      note: input.note,
      ...clockTimes(member, input),
    })
    .where(and(eq(timeEntries.id, id), eq(timeEntries.workspaceId, member.workspaceId)))
    .returning({ id: timeEntries.id });
  if (!changed.length) throw new Refusal("That time isn't there any more. Reload the page.");
}

export async function deleteEntry(tx: Db, member: Member, id: string): Promise<void> {
  await tx.delete(timeEntries).where(and(eq(timeEntries.id, id), eq(timeEntries.workspaceId, member.workspaceId)));
}

export async function startTimer(tx: Db, member: Member, projectId: string, note: string, now: Date): Promise<void> {
  await tx.insert(timeEntries).values({
    workspaceId: member.workspaceId,
    userId: member.userId,
    projectId,
    workDate: localDate(now, member.timezone),
    startedAt: now,
    note,
    source: "timer",
    sourceLabel: "From your timer",
    billable: sql`(select billable from public.projects where id = ${projectId})`,
  });
}

/** Stops the running timer. Stopping one that was stopped somewhere else changes nothing. */
export async function stopTimer(tx: Db, member: Member, now: Date): Promise<void> {
  const [running] = await tx
    .select()
    .from(timeEntries)
    .where(and(eq(timeEntries.userId, member.userId), isNull(timeEntries.minutes)))
    .for("update");
  if (!running?.startedAt) return;
  const minutes = Math.max(1, Math.round((now.getTime() - running.startedAt.getTime()) / 60_000));
  if (minutes > 24 * 60) {
    throw new Refusal("This timer has run for more than a day. Open it and set when you really stopped.");
  }
  const endedAt = new Date(Math.max(now.getTime(), running.startedAt.getTime() + 60_000));
  await tx
    .update(timeEntries)
    .set({ minutes, endedAt, sourceLabel: "From your timer" })
    .where(eq(timeEntries.id, running.id));
}

/** Turns a draft into logged time. Doing it twice, from two tabs, logs it once. */
export async function acceptSuggestion(
  tx: Db,
  member: Member,
  id: string,
  now: Date,
  projectId?: string,
): Promise<void> {
  const [draft] = await tx
    .select()
    .from(suggestions)
    .where(and(eq(suggestions.id, id), eq(suggestions.userId, member.userId), isNull(suggestions.decision)))
    .for("update");
  if (!draft) return;
  const project = projectId ?? draft.projectId;
  if (!project) throw new Refusal("Choose who this was for first.");
  const input: EntryInput = {
    projectId: project,
    date: draft.workDate,
    start: minuteOfDay(draft.startedAt, member.timezone),
    minutes: Math.round((draft.endedAt.getTime() - draft.startedAt.getTime()) / 60_000),
    note: draft.note,
  };
  const entryId = await addEntry(tx, member, input, now, { source: draft.source, label: `From ${draft.sourceLabel}` });
  await tx.update(suggestions).set({ decision: "accepted", decidedAt: now, entryId }).where(eq(suggestions.id, id));
}

export async function dismissSuggestion(tx: Db, member: Member, id: string, now: Date): Promise<void> {
  await tx
    .update(suggestions)
    .set({ decision: "dismissed", decidedAt: now })
    .where(and(eq(suggestions.id, id), eq(suggestions.userId, member.userId), isNull(suggestions.decision)));
}

export type RunningTimer = { id: string; workDate: string; startedAt: Date };

/** The person's running timer on a day other than `date`, such as one left on overnight. */
export async function timerFromAnotherDay(tx: Db, member: Member, date: string): Promise<RunningTimer | null> {
  const [row] = await tx
    .select({ id: timeEntries.id, workDate: timeEntries.workDate, startedAt: timeEntries.startedAt })
    .from(timeEntries)
    .where(
      and(
        eq(timeEntries.workspaceId, member.workspaceId),
        eq(timeEntries.userId, member.userId),
        isNull(timeEntries.minutes),
        ne(timeEntries.workDate, date),
      ),
    )
    .orderBy(desc(timeEntries.startedAt));
  return row?.startedAt ? { ...row, startedAt: row.startedAt } : null;
}
