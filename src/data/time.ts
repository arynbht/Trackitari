import { and, asc, desc, eq, inArray, isNull, max, ne, sql } from "drizzle-orm";
import type { Tx } from "./db";
import { clients, projects, suggestions, tasks, timeEntries } from "./schema";
import { overlapWith } from "@/domain/day";
import type { QuickAddProject } from "@/domain/quick-add";
import { formatClock, instantAt, localDate, minuteOfDay } from "@/domain/time";
import { Refusal } from "./refusal";
import { daysOf } from "./days";
import { newId } from "./id";
import type { Me } from "./me";

/** Projects time can go on, the last worked on first. Old time brought in today doesn't count as used today. */
export async function openProjects(tx: Tx): Promise<QuickAddProject[]> {
  const worked = max(timeEntries.workDate);
  const logged = max(timeEntries.createdAt);
  return tx
    .select({ id: projects.id, name: projects.name, clientId: clients.id, clientName: clients.name })
    .from(projects)
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(timeEntries, eq(timeEntries.projectId, projects.id))
    .where(and(isNull(projects.archivedAt), isNull(clients.archivedAt)))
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
export async function timeProjects(tx: Tx): Promise<TimeProject[]> {
  const open = await openProjects(tx);
  const about = await tx
    .select({ id: clients.id, color: clients.color, noteRequired: clients.noteRequired })
    .from(clients);
  const left = await tx
    .select({ id: tasks.id, name: tasks.name, projectId: tasks.projectId })
    .from(tasks)
    .where(isNull(tasks.doneAt))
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

async function refuseOverlap(tx: Tx, me: Me, input: EntryInput, now: Date, except: string) {
  if (input.start === null) return;
  const [day] = await daysOf(tx, me, input.date, input.date, now);
  const other = overlapWith(day?.blocks ?? [], input.start, input.minutes, except);
  if (!other || other.start === null) return;
  const until = other.kind === "running" ? "now" : formatClock(other.start + other.minutes);
  throw new Refusal(`You already have ${other.clientName} from ${formatClock(other.start)} to ${until}.`);
}

const clockTimes = (me: Me, { date, start, minutes }: EntryInput) => {
  if (start === null) return { startedAt: null, endedAt: null };
  const startedAt = instantAt(date, start, me.timezone);
  return { startedAt, endedAt: new Date(startedAt.getTime() + minutes * 60_000) };
};

type Origin = {
  source: (typeof timeEntries.$inferInsert)["source"];
  label: string;
  /** When it really was. A clock time alone could be either of two when the clocks go back. */
  times?: { startedAt: Date; endedAt: Date };
};

export async function addEntry(
  tx: Tx,
  me: Me,
  input: EntryInput,
  now: Date,
  from: Origin = {
    source: "typed",
    label: "Typed by you",
  },
): Promise<string> {
  const id = newId();
  await refuseOverlap(tx, me, input, now, id);
  await tx.insert(timeEntries).values({
    id,
    projectId: input.projectId,
    taskId: input.taskId ?? null,
    workDate: input.date,
    minutes: input.minutes,
    note: input.note,
    source: from.source,
    sourceLabel: from.label,
    billable: billableByDefault(input.projectId),
    ...(from.times ?? clockTimes(me, input)),
  });
  return id;
}

const GONE = "That time isn't there any more.";

/** The entries with these ids. */
export const entriesOf = (tx: Tx, ids: string[]) => tx.select().from(timeEntries).where(inArray(timeEntries.id, ids));

const billableByDefault = (projectId: string) => sql<boolean>`(select billable from projects where id = ${projectId})`;

/** Time that was as billable as its project follows the new project. Time someone set by hand stays as they set it. */
export const billableOn = (projectId: string) => sql<boolean>`(
  select case
    when p.fixed_cents is not null then 0
    when ${timeEntries.billable} = (select b.billable from projects b where b.id = ${timeEntries.projectId}) then p.billable
    else ${timeEntries.billable}
  end
  from projects p where p.id = ${projectId}
)`;

export async function changeEntry(tx: Tx, me: Me, id: string, input: EntryInput, now: Date): Promise<void> {
  const [entry] = await entriesOf(tx, [id]);
  if (!entry) throw new Refusal(GONE);
  await refuseOverlap(tx, me, input, now, id);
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
      ...clockTimes(me, input),
    })
    .where(eq(timeEntries.id, id));
}

/** A new length for time that keeps everything else, including when it started. */
export async function changeLength(tx: Tx, me: Me, id: string, minutes: number, now: Date): Promise<void> {
  const [entry] = await entriesOf(tx, [id]);
  if (!entry) throw new Refusal(GONE);
  if (entry.minutes === null) throw new Refusal("This timer is still running. Stop it first.");
  const start = entry.startedAt && minuteOfDay(entry.startedAt, me.timezone);
  await changeEntry(tx, me, id, { ...entry, date: entry.workDate, start, minutes }, now);
}

export async function deleteEntry(tx: Tx, id: string): Promise<void> {
  await tx.delete(timeEntries).where(eq(timeEntries.id, id));
}

export async function startTimer(
  tx: Tx,
  me: Me,
  projectId: string,
  note: string,
  now: Date,
  taskId: string | null = null,
): Promise<void> {
  await tx.insert(timeEntries).values({
    projectId,
    taskId,
    workDate: localDate(now, me.timezone),
    startedAt: now,
    note,
    source: "timer",
    sourceLabel: "From your timer",
    billable: billableByDefault(projectId),
  });
}

/** Stops the running timer. Stopping one that has stopped changes nothing. */
export async function stopTimer(tx: Tx, now: Date): Promise<void> {
  const [running] = await tx.select().from(timeEntries).where(isNull(timeEntries.minutes));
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

/** Turns a draft into logged time. Doing it twice logs it once. */
export async function acceptSuggestion(tx: Tx, me: Me, id: string, now: Date, projectId?: string): Promise<void> {
  const [draft] = await tx
    .select()
    .from(suggestions)
    .where(and(eq(suggestions.id, id), isNull(suggestions.decision)));
  if (!draft) return;
  const project = projectId ?? draft.projectId;
  if (!project) throw new Refusal("Choose who this was for first.");
  const input: EntryInput = {
    projectId: project,
    date: draft.workDate,
    start: minuteOfDay(draft.startedAt, me.timezone),
    minutes: Math.round((draft.endedAt.getTime() - draft.startedAt.getTime()) / 60_000),
    note: draft.note,
  };
  const { source, sourceLabel, startedAt, endedAt } = draft;
  const label = sourceLabel.startsWith("From ") ? sourceLabel : `From ${sourceLabel}`;
  const entryId = await addEntry(tx, me, input, now, { source, label, times: { startedAt, endedAt } });
  await tx.update(suggestions).set({ decision: "accepted", decidedAt: now, entryId }).where(eq(suggestions.id, id));
}

export async function dismissSuggestion(tx: Tx, id: string, now: Date): Promise<void> {
  await tx
    .update(suggestions)
    .set({ decision: "dismissed", decidedAt: now })
    .where(and(eq(suggestions.id, id), isNull(suggestions.decision)));
}

export type RunningTimer = { id: string; workDate: string; startedAt: Date };

/** The running timer on a day other than `date`, such as one left on overnight. */
export async function timerFromAnotherDay(tx: Tx, date: string): Promise<RunningTimer | null> {
  const [row] = await tx
    .select({ id: timeEntries.id, workDate: timeEntries.workDate, startedAt: timeEntries.startedAt })
    .from(timeEntries)
    .where(and(isNull(timeEntries.minutes), ne(timeEntries.workDate, date)))
    .orderBy(desc(timeEntries.startedAt));
  return row?.startedAt ? { ...row, startedAt: row.startedAt } : null;
}
