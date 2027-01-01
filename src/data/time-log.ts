import { and, asc, desc, eq, gte, isNotNull, lte, or, sql, type SQL } from "drizzle-orm";
import type { Tx } from "./db";
import { has } from "./find";
import type { Me } from "./me";
import { clients, projects, tasks, timeEntries } from "./schema";
import { blockAmount, type Block } from "@/domain/day";
import type { LogState } from "@/domain/log-state";
import { SHOWS, type LogView, type Show } from "@/domain/log-view";
import { PICTURE_DAYS, type WeekShare } from "@/domain/log-picture";
import { addDays, minuteOfDay } from "@/domain/time";
import { canBill, entryCents, isBilled } from "./unbilled";

const SHOWN: Record<Show, SQL> = {
  typed: sql`${timeEntries.source} = 'typed'`,
  billable: sql`${timeEntries.billable}`,
  unbillable: sql`not ${timeEntries.billable}`,
  billed: isBilled,
  unbilled: sql`(${timeEntries.billable} and not ${isBilled})`,
};

type Limits = { days?: boolean; show?: boolean };

/** Finished time a view covers. */
function matching(view: LogView, { days = true, show = true }: Limits = {}) {
  return and(
    isNotNull(timeEntries.minutes),
    view.client ? eq(projects.clientId, view.client) : undefined,
    view.project ? eq(timeEntries.projectId, view.project) : undefined,
    view.task ? eq(timeEntries.taskId, view.task) : undefined,
    ...saying(view.find),
    show && view.show ? SHOWN[view.show] : undefined,
    days && view.from ? gte(timeEntries.workDate, view.from) : undefined,
    days && view.to ? lte(timeEntries.workDate, view.to) : undefined,
  );
}

/** Every word has to be somewhere: in the note, the task, the project, the client or where it came from. */
const saying = (find: string) =>
  find
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      const places = [timeEntries.note, tasks.name, projects.name, clients.name, timeEntries.sourceLabel];
      return or(...places.map((place) => has(place, word)));
    });

export type LogChoices = {
  clients: { id: string; name: string }[];
  projects: { id: string; name: string; clientId: string; clientName: string }[];
  tasks: { id: string; name: string; projectId: string }[];
};

/** What the log can be narrowed to, finished and archived work included. */
export async function logChoices(tx: Tx): Promise<LogChoices> {
  return {
    clients: await tx.select({ id: clients.id, name: clients.name }).from(clients).orderBy(asc(clients.name)),
    projects: await tx
      .select({ id: projects.id, name: projects.name, clientId: clients.id, clientName: clients.name })
      .from(projects)
      .innerJoin(clients, eq(clients.id, projects.clientId))
      .orderBy(asc(clients.name), asc(projects.name)),
    tasks: await tx
      .select({ id: tasks.id, name: tasks.name, projectId: tasks.projectId })
      .from(tasks)
      .orderBy(asc(tasks.position), asc(tasks.name)),
  };
}

/** Leaves out a client, project or task that isn't there, or that doesn't go with the rest. */
export function onlyKnown(view: LogView, choices: LogChoices): LogView {
  const client = choices.clients.find(({ id }) => id === view.client);
  const project = choices.projects.find(
    ({ id, clientId }) => id === view.project && (!client || clientId === client.id),
  );
  const task = choices.tasks.find(
    ({ id, projectId }) =>
      id === view.task &&
      (!project || projectId === project.id) &&
      (!client || choices.projects.some((p) => p.id === projectId && p.clientId === client.id)),
  );
  return {
    ...view,
    client: client?.id ?? null,
    project: project?.id ?? null,
    task: task?.id ?? null,
  };
}

/** `all` is how many there are with no `show`. The sums are of what the view shows. */
export type LogTotals = {
  counts: Record<Show | "all", number>;
  entries: number;
  minutes: number;
  cents: number;
  unbilledCents: number;
};

const joined = (tx: Tx, fields: Record<string, SQL<number>>) =>
  tx
    .select(fields)
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(tasks, eq(tasks.id, timeEntries.taskId));

export async function logTotals(tx: Tx, view: LogView): Promise<LogTotals> {
  const shown = view.show ? SHOWN[view.show] : sql`true`;
  const count = (when: SQL) => sql<number>`count(*) filter (where ${when})`.mapWith(Number);
  const sum = (what: SQL, when: SQL) =>
    sql<number>`coalesce(sum(${what}) filter (where ${when} and ${shown}), 0)`.mapWith(Number);
  const [row = {}] = await joined(tx, {
    all: count(sql`true`),
    ...Object.fromEntries(SHOWS.map((show) => [show, count(SHOWN[show])])),
    entries: count(shown),
    minutes: sum(sql`${timeEntries.minutes}`, sql`true`),
    cents: sum(entryCents, sql`${timeEntries.billable}`),
    unbilledCents: sum(entryCents, canBill),
  }).where(matching(view, { show: false }));
  const { entries = 0, minutes = 0, cents: earned = 0, unbilledCents = 0, ...counts } = row;
  return {
    counts: counts as LogTotals["counts"],
    entries,
    minutes,
    cents: earned,
    unbilledCents,
  };
}

export type LogRow = { block: Block; from: string; state: LogState };

export type LogDay = { date: string; minutes: number; cents: number; rows: LogRow[] };

export type LogPart = { days: LogDay[]; more: boolean };

const FROM: Record<(typeof timeEntries.$inferSelect)["source"], string> = {
  timer: "Timer",
  typed: "Typed",
  commits: "Commits",
  claude_code: "Claude Code",
  calendar: "Calendar",
  import: "Import",
};

/** Enough whole days, the newest first, to hold at least `atLeast` entries. */
export async function logDays(tx: Tx, me: Me, view: LogView, atLeast: number): Promise<LogPart> {
  const perDay = await tx
    .select({ date: timeEntries.workDate, count: sql<number>`count(*)`.mapWith(Number) })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(tasks, eq(tasks.id, timeEntries.taskId))
    .where(matching(view))
    .groupBy(timeEntries.workDate)
    .orderBy(desc(timeEntries.workDate));
  let held = 0;
  const cut = perDay.findIndex((day) => (held += day.count) >= atLeast);
  const oldest = perDay[cut === -1 ? perDay.length - 1 : cut]?.date;
  if (!oldest) return { days: [], more: false };
  const rows = await logRows(tx, me, { ...view, from: oldest });
  const days = perDay.filter(({ date }) => date >= oldest).map(({ date }) => dayOf(date, rows));
  return { days, more: cut !== -1 && cut < perDay.length - 1 };
}

type DatedRow = LogRow & { date: string };

function dayOf(date: string, rows: DatedRow[]): LogDay {
  const mine = rows.filter((row) => row.date === date);
  return {
    date,
    minutes: mine.reduce((sum, { block }) => sum + block.minutes, 0),
    cents: mine.reduce((sum, { block }) => sum + blockAmount(block), 0),
    rows: mine,
  };
}

/** Every entry of a view, the newest first. */
export async function logRows(tx: Tx, me: Me, view: LogView): Promise<DatedRow[]> {
  const found = await tx
    .select({
      entry: timeEntries,
      project: projects.name,
      client: { name: clients.name, color: clients.color },
      task: { id: tasks.id, name: tasks.name },
      billed: isBilled,
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(tasks, eq(tasks.id, timeEntries.taskId))
    .where(matching(view))
    .orderBy(
      desc(timeEntries.workDate),
      sql`${timeEntries.startedAt} desc nulls last`,
      desc(timeEntries.createdAt),
      asc(timeEntries.id),
    );
  return found.map(({ entry, project, client, task, billed }) => ({
    date: entry.workDate,
    from: FROM[entry.source],
    state: stateOf(entry.billable, billed),
    block: {
      id: entry.id,
      kind: "done",
      projectId: entry.projectId,
      projectName: project,
      clientName: client.name,
      color: client.color,
      start: entry.startedAt && minuteOfDay(entry.startedAt, me.timezone),
      minutes: entry.minutes ?? 0,
      chargeMinutes: entry.chargeMinutes ?? 0,
      billable: entry.billable,
      rateCents: entry.billable ? entry.rateCents : 0,
      note: entry.note,
      source: entry.sourceLabel,
      billed,
      task,
    },
  }));
}

function stateOf(billable: boolean, billed: boolean): LogState {
  if (billed) return "billed";
  return billable ? "unbilled" : "unbillable";
}

/** What each client's time came to in each week of the picture that starts on `start`. */
export async function logPicture(tx: Tx, view: LogView, start: string): Promise<WeekShare[]> {
  const monday = sql<string>`date(${timeEntries.workDate}, '-6 days', 'weekday 1')`;
  return tx
    .select({
      monday,
      clientId: clients.id,
      clientName: clients.name,
      color: clients.color,
      minutes: sql<number>`sum(${timeEntries.minutes})`.mapWith(Number),
      cents: sql<number>`coalesce(sum(${entryCents}) filter (where ${timeEntries.billable}), 0)`.mapWith(Number),
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(tasks, eq(tasks.id, timeEntries.taskId))
    .where(matching({ ...view, from: start, to: addDays(start, PICTURE_DAYS - 1) }))
    .groupBy(sql`1`, clients.id);
}
