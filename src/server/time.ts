import "server-only";
import { and, asc, desc, eq, isNull, max, ne, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { clients, projects, suggestions, tasks, timeEntries } from "@/db/schema";
import { overlapWith } from "@/domain/day";
import type { QuickAddProject } from "@/domain/quick-add";
import { formatClock, instantAt, localDate, minuteOfDay } from "@/domain/time";
import { Refusal } from "./action";
import { daysOf } from "./days";
import { changeable, refuseVoided } from "./locked-time";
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

/** A project as the time window needs it. */
export type TimeProject = QuickAddProject & {
  color: string;
  noteRequired: boolean;
  /** Only the ones still to do. */
  tasks: { id: string; name: string }[];
};

/** The projects time can go on, with what is left to do on each. */
export async function timeProjects(tx: Db, member: Member): Promise<TimeProject[]> {
  const open = await openProjects(tx, member);
  const about = await tx
    .select({ id: clients.id, color: clients.color, noteRequired: clients.noteRequired })
    .from(clients)
    .where(eq(clients.workspaceId, member.workspaceId));
  const left = await tx
    .select({ id: tasks.id, name: tasks.name, projectId: tasks.projectId })
    .from(tasks)
    .where(and(eq(tasks.workspaceId, member.workspaceId), isNull(tasks.doneAt)))
    .orderBy(asc(tasks.position), asc(tasks.name));
  return open.map((project) => {
    const client = about.find(({ id }) => id === project.clientId);
    return {
      ...project,
      color: client?.color ?? "sand",
      noteRequired: client?.noteRequired ?? false,
      tasks: left.filter((task) => task.projectId === project.id).map(({ id, name }) => ({ id, name })),
    };
  });
}

export type EntryInput = {
  projectId: string;
  date: string;
  /** Minutes after midnight, or null when only the length is known. */
  start: number | null;
  minutes: number;
  note: string;
  /** Null for none. Left out, time keeps the task it has as long as it stays on the project. */
  taskId?: string | null;
};

async function refuseOverlap(
  tx: Db,
  member: Member,
  input: EntryInput,
  now: Date,
  except: string,
  whose = member.userId,
) {
  if (input.start === null) return;
  const [day] = await daysOf(tx, { ...member, userId: whose }, input.date, input.date, now);
  const other = overlapWith(day?.blocks ?? [], input.start, input.minutes, except);
  if (!other || other.start === null) return;
  const until = other.kind === "running" ? "now" : formatClock(other.start + other.minutes);
  const who = whose === member.userId ? "You" : "They";
  throw new Refusal(`${who} already have ${other.clientName} from ${formatClock(other.start)} to ${until}.`);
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
  id: string = crypto.randomUUID(),
): Promise<string> {
  await refuseOverlap(tx, member, input, now, id);
  const [row] = await tx
    .insert(timeEntries)
    .values({
      id,
      workspaceId: member.workspaceId,
      userId: member.userId,
      projectId: input.projectId,
      taskId: input.taskId ?? null,
      workDate: input.date,
      minutes: input.minutes,
      note: input.note,
      source: from.source,
      sourceLabel: from.label,
      billable: sql`(select billable from public.projects where id = ${input.projectId})`,
      ...clockTimes(member, input),
    })
    .onConflictDoNothing({ target: timeEntries.id })
    .returning({ id: timeEntries.id });
  if (!row) await refuseUnlessMine(tx, member, id);
  return id;
}

/**
 * Time a person is adding now. When it reached the server before and the answer got lost, what they
 * typed since is a correction of it.
 */
export async function addOrCorrect(tx: Db, member: Member, input: EntryInput, now: Date, id?: string): Promise<void> {
  const [before] = id ? await tx.select().from(timeEntries).where(mine(member, id)) : [];
  if (!before) {
    await addEntry(tx, member, input, now, undefined, id);
    return;
  }
  const start = before.startedAt && minuteOfDay(before.startedAt, member.timezone);
  const same =
    before.projectId === input.projectId &&
    before.workDate === input.date &&
    before.minutes === input.minutes &&
    before.note === input.note &&
    before.taskId === (input.taskId ?? null) &&
    start === input.start;
  if (!same) await changeEntry(tx, member, before.id, input, now);
}

const mine = (member: Member, id: string) =>
  and(eq(timeEntries.id, id), eq(timeEntries.workspaceId, member.workspaceId), eq(timeEntries.userId, member.userId));

/** The device sent this before and never heard back. Anyone else's id is a mistake. */
async function refuseUnlessMine(tx: Db, member: Member, id: string) {
  const [before] = await tx.select({ id: timeEntries.id }).from(timeEntries).where(mine(member, id));
  if (!before) throw new Refusal("That time couldn't be saved. Add it again.");
}

/** Time that was as billable as its project follows the new project. Time someone set by hand stays as they set it. */
export const billableOn = (projectId: string) => sql`(
  select case
    when p.fixed_cents is not null then false
    when ${timeEntries.billable} = (select b.billable from public.projects b where b.id = ${timeEntries.projectId}) then p.billable
    else ${timeEntries.billable}
  end
  from public.projects p where p.id = ${projectId}
)`;

export async function changeEntry(tx: Db, member: Member, id: string, input: EntryInput, now: Date): Promise<void> {
  const [entry] = await changeable(tx, member, [id]);
  if (!entry) throw new Refusal("That time isn't there any more. Reload the page.");
  await refuseOverlap(tx, member, input, now, id, entry.userId);
  const moved = entry.projectId !== input.projectId;
  await tx
    .update(timeEntries)
    .set({
      projectId: input.projectId,
      taskId: input.taskId === undefined && !moved ? entry.taskId : (input.taskId ?? null),
      billable: moved ? billableOn(input.projectId) : entry.billable,
      workDate: input.date,
      minutes: input.minutes,
      note: input.note,
      ...clockTimes(member, input),
    })
    .where(eq(timeEntries.id, id));
}

/** A new length for time that keeps everything else, including when it started. */
export async function changeLength(tx: Db, member: Member, id: string, minutes: number, now: Date): Promise<void> {
  const [entry] = await changeable(tx, member, [id]);
  if (!entry) throw new Refusal("That time isn't there any more. Reload the page.");
  if (entry.minutes === null) throw new Refusal("This timer is still running. Stop it first.");
  const start = entry.startedAt && minuteOfDay(entry.startedAt, member.timezone);
  await changeEntry(tx, member, id, { ...entry, date: entry.workDate, start, minutes }, now);
}

export async function deleteEntry(tx: Db, member: Member, id: string): Promise<void> {
  await changeable(tx, member, [id]);
  await refuseVoided(tx, [id]);
  await tx.delete(timeEntries).where(and(eq(timeEntries.id, id), eq(timeEntries.workspaceId, member.workspaceId)));
}

export async function startTimer(
  tx: Db,
  member: Member,
  projectId: string,
  note: string,
  now: Date,
  taskId: string | null = null,
): Promise<void> {
  await tx.insert(timeEntries).values({
    workspaceId: member.workspaceId,
    userId: member.userId,
    projectId,
    taskId,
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
