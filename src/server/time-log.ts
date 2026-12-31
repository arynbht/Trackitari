import "server-only";
import { and, asc, desc, eq, gte, ilike, isNotNull, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/client";
import { billedTime, clients, profiles, projects, tasks, timeEntries } from "@/db/schema";
import { blockAmount, type Block } from "@/domain/day";
import type { LogState } from "@/domain/log-state";
import { SHOWS, type LogView, type Show } from "@/domain/log-view";
import { PICTURE_DAYS, type WeekShare } from "@/domain/log-picture";
import { addDays, minuteOfDay } from "@/domain/time";
import type { Member } from "./member";
import { isApproved } from "./unbilled";

/** A fixed price is billed instead of the hours, also when an invoice with some of them was voided. */
const canBill = sql`${timeEntries.billable} and ${projects.fixedCents} is null`;
const isBilled = sql`${billedTime.id} is not null`;
const cents = sql`round(${timeEntries.chargeMinutes}::numeric * ${timeEntries.rateCents} / 60)`;

const SHOWN: Record<Show, SQL> = {
  unbilled: sql`(${canBill} and not ${isBilled})`,
  waiting: sql`(${canBill} and not ${isBilled} and not ${isApproved})`,
  billed: isBilled,
  typed: sql`${timeEntries.source} = 'typed'`,
  billable: sql`${timeEntries.billable}`,
  unbillable: sql`not ${timeEntries.billable}`,
};

const onLiveInvoice = and(eq(billedTime.timeEntryId, timeEntries.id), isNull(billedTime.releasedAt));

type Limits = { days?: boolean; show?: boolean };

/** Finished time a view covers. The database's rules decide whose time that can be. */
function matching(member: Member, view: LogView, { days = true, show = true }: Limits = {}) {
  return and(
    eq(timeEntries.workspaceId, member.workspaceId),
    isNotNull(timeEntries.minutes),
    view.client ? eq(projects.clientId, view.client) : undefined,
    view.project ? eq(timeEntries.projectId, view.project) : undefined,
    view.task ? eq(timeEntries.taskId, view.task) : undefined,
    view.person ? eq(timeEntries.userId, view.person) : undefined,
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
      const like = `%${word.replace(/[\\%_]/g, "\\$&")}%`;
      const places = [timeEntries.note, tasks.name, projects.name, clients.name, timeEntries.sourceLabel];
      return or(...places.map((place) => ilike(place, like)));
    });

export type LogChoices = {
  clients: { id: string; name: string }[];
  projects: { id: string; name: string; clientId: string; clientName: string }[];
  tasks: { id: string; name: string; projectId: string }[];
  /** Empty for a member, who only sees their own time. */
  people: { id: string; name: string }[];
};

const nameOf = sql<string>`coalesce(nullif(${profiles.name}, ''), ${profiles.email}, 'Someone who left')`;

/** What the log can be narrowed to, finished and archived work included. */
export async function logChoices(tx: Db, member: Member): Promise<LogChoices> {
  const here = member.workspaceId;
  return {
    clients: await tx
      .select({ id: clients.id, name: clients.name })
      .from(clients)
      .where(eq(clients.workspaceId, here))
      .orderBy(asc(clients.name)),
    projects: await tx
      .select({ id: projects.id, name: projects.name, clientId: clients.id, clientName: clients.name })
      .from(projects)
      .innerJoin(clients, eq(clients.id, projects.clientId))
      .where(eq(projects.workspaceId, here))
      .orderBy(asc(clients.name), asc(projects.name)),
    tasks: await tx
      .select({ id: tasks.id, name: tasks.name, projectId: tasks.projectId })
      .from(tasks)
      .where(eq(tasks.workspaceId, here))
      .orderBy(asc(tasks.position), asc(tasks.name)),
    people: member.canManage
      ? await tx
          .selectDistinct({ id: timeEntries.userId, name: nameOf })
          .from(timeEntries)
          .leftJoin(profiles, eq(profiles.id, timeEntries.userId))
          .where(eq(timeEntries.workspaceId, here))
          .orderBy(asc(nameOf))
      : [],
  };
}

/** Leaves out a client, project, task or person that isn't there, or that doesn't go with the rest. */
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
  const person = choices.people.find(({ id }) => id === view.person);
  return {
    ...view,
    client: client?.id ?? null,
    project: project?.id ?? null,
    task: task?.id ?? null,
    person: person?.id ?? null,
  };
}

/** `all` is how many there are with no `show`. The sums are of what the view shows. */
export type LogTotals = {
  counts: Record<Show | "all", number>;
  entries: number;
  minutes: number;
  /** This and `unbilledCents` are zero for a member. */
  cents: number;
  unbilledCents: number;
};

const joined = (tx: Db, fields: Record<string, SQL<number>>) =>
  tx
    .select(fields)
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(tasks, eq(tasks.id, timeEntries.taskId))
    .leftJoin(billedTime, onLiveInvoice);

export async function logTotals(tx: Db, member: Member, view: LogView): Promise<LogTotals> {
  const shown = view.show ? SHOWN[view.show] : sql`true`;
  const count = (when: SQL) => sql<number>`count(*) filter (where ${when})`.mapWith(Number);
  const sum = (what: SQL, when: SQL) =>
    sql<number>`coalesce(sum(${what}) filter (where ${when} and ${shown}), 0)`.mapWith(Number);
  const [row = {}] = await joined(tx, {
    all: count(sql`true`),
    ...Object.fromEntries(SHOWS.map((show) => [show, count(SHOWN[show])])),
    entries: count(shown),
    minutes: sum(sql`${timeEntries.minutes}`, sql`true`),
    cents: sum(cents, sql`${timeEntries.billable}`),
    unbilledCents: sum(cents, SHOWN.unbilled),
  }).where(matching(member, view, { show: false }));
  const { entries = 0, minutes = 0, cents: earned = 0, unbilledCents = 0, ...counts } = row;
  return {
    counts: counts as LogTotals["counts"],
    entries,
    minutes,
    cents: member.canManage ? earned : 0,
    unbilledCents: member.canManage ? unbilledCents : 0,
  };
}

export type LogRow = { block: Block; from: string; who: string; state: LogState; invoiceId: string | null };

export type LogDay = { date: string; minutes: number; cents: number; rows: LogRow[] };

export type LogPart = { days: LogDay[]; more: boolean };

const FROM: Record<(typeof timeEntries.$inferSelect)["source"], string> = {
  timer: "Timer",
  typed: "Typed",
  github: "Commits",
  claude_code: "Claude Code",
  calendar: "Calendar",
  import: "Import",
};

/** Enough whole days, the newest first, to hold at least `atLeast` entries. */
export async function logDays(tx: Db, member: Member, view: LogView, atLeast: number): Promise<LogPart> {
  const perDay = await tx
    .select({ date: timeEntries.workDate, count: sql<number>`count(*)`.mapWith(Number) })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(tasks, eq(tasks.id, timeEntries.taskId))
    .leftJoin(billedTime, onLiveInvoice)
    .where(matching(member, view))
    .groupBy(timeEntries.workDate)
    .orderBy(desc(timeEntries.workDate));
  let held = 0;
  const cut = perDay.findIndex((day) => (held += day.count) >= atLeast);
  const oldest = perDay[cut === -1 ? perDay.length - 1 : cut]?.date;
  if (!oldest) return { days: [], more: false };
  const rows = await logRows(tx, member, { ...view, from: oldest });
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
export async function logRows(tx: Db, member: Member, view: LogView): Promise<DatedRow[]> {
  const found = await tx
    .select({
      entry: timeEntries,
      project: projects.name,
      client: { name: clients.name, color: clients.color },
      task: { id: tasks.id, name: tasks.name },
      invoiceId: billedTime.invoiceId,
      waiting: sql<boolean>`not ${isApproved}`,
      who: nameOf,
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(tasks, eq(tasks.id, timeEntries.taskId))
    .leftJoin(billedTime, onLiveInvoice)
    .leftJoin(profiles, eq(profiles.id, timeEntries.userId))
    .where(matching(member, view))
    .orderBy(
      desc(timeEntries.workDate),
      sql`${timeEntries.startedAt} desc nulls last`,
      desc(timeEntries.createdAt),
      asc(timeEntries.id),
    );
  return found.map(({ entry, project, client, task, invoiceId, waiting, who }) => ({
    date: entry.workDate,
    from: FROM[entry.source],
    who,
    invoiceId,
    state: stateOf(member, { billed: invoiceId !== null, billable: entry.billable, waiting }),
    block: {
      id: entry.id,
      kind: "done",
      projectId: entry.projectId,
      projectName: project,
      clientName: client.name,
      color: client.color,
      start: entry.startedAt && minuteOfDay(entry.startedAt, member.timezone),
      minutes: entry.minutes ?? 0,
      chargeMinutes: entry.chargeMinutes ?? 0,
      billable: entry.billable,
      rateCents: member.canManage && entry.billable ? entry.rateCents : 0,
      note: entry.note,
      source: entry.sourceLabel,
      billed: invoiceId !== null,
      approved: entry.approvedAt !== null,
      task,
    },
  }));
}

/** A member can't see bills, so approved is the last they hear of their time. */
function stateOf(member: Member, is: { billed: boolean; billable: boolean; waiting: boolean }): LogState {
  if (is.billed) return "billed";
  if (!is.billable) return "unbillable";
  if (is.waiting) return "waiting";
  return member.canManage ? "unbilled" : "approved";
}

/** What each client's time came to in each week of the picture that starts on `start`. */
export async function logPicture(tx: Db, member: Member, view: LogView, start: string): Promise<WeekShare[]> {
  const monday = sql<string>`to_char(date_trunc('week', ${timeEntries.workDate}::timestamp), 'YYYY-MM-DD')`;
  const rows = await tx
    .select({
      monday,
      clientId: clients.id,
      clientName: clients.name,
      color: clients.color,
      minutes: sql<number>`sum(${timeEntries.minutes})`.mapWith(Number),
      cents: sql<number>`coalesce(sum(${cents}) filter (where ${timeEntries.billable}), 0)`.mapWith(Number),
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(tasks, eq(tasks.id, timeEntries.taskId))
    .leftJoin(billedTime, onLiveInvoice)
    .where(matching(member, { ...view, from: start, to: addDays(start, PICTURE_DAYS - 1) }))
    .groupBy(sql`1`, clients.id);
  return member.canManage ? rows : rows.map((row) => ({ ...row, cents: 0 }));
}
