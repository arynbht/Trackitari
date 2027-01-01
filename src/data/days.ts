import { and, asc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { overlapWith, type Block, type DayBlocks } from "@/domain/day";
import { roundUp } from "@/domain/money";
import { addDays, formatClock, instantAt, localDate, minuteOfDay } from "@/domain/time";
import type { Tx } from "./db";
import type { Me } from "./me";
import { activity, clients, projects, suggestions, tasks, timeEntries } from "./schema";
import { isBilled } from "./unbilled";

type ProjectRow = typeof projects.$inferSelect | null;
type ClientRow = typeof clients.$inferSelect | null;

const length = (start: Date, end: Date) => Math.max(1, Math.round((end.getTime() - start.getTime()) / 60_000));

const belongsTo = (project: ProjectRow, client: ClientRow) => ({
  projectId: project?.id ?? null,
  projectName: project?.name ?? "",
  clientName: client?.name ?? "",
  color: client?.color ?? "sand",
});

/** What time on a project would be charged at, for time that isn't logged yet. */
const terms = {
  rateCents: sql<number | null>`(select rate_cents from project_terms where project_id = ${projects.id})`,
  step: sql<number | null>`(select step from project_terms where project_id = ${projects.id})`,
};

/** What was logged, what the app thinks is missing, and what is still to come. */
export async function daysOf(tx: Tx, me: Me, from: string, to: string, now: Date): Promise<DayBlocks[]> {
  const days = new Map<string, DayBlocks>();
  for (let date = from; date <= to; date = addDays(date, 1)) days.set(date, { date, blocks: [], commits: [] });

  for (const { date, block } of await loggedBlocks(tx, me, from, to, now)) days.get(date)?.blocks.push(block);
  for (const { date, block } of await missingBlocks(tx, me, from, to)) days.get(date)?.blocks.push(block);
  for (const row of await eventsBetween(tx, me, from, to)) {
    const day = days.get(localDate(row.event.happenedAt, me.timezone));
    if (day) addEvent(day, row, me, now);
  }
  return [...days.values()];
}

type EventRow = Awaited<ReturnType<typeof eventsBetween>>[number];

/** A commit is a dot on the day. A meeting still to come is a planned block, unless its time is taken. */
function addEvent(day: DayBlocks, { event, project, client, rateCents, step }: EventRow, me: Me, now: Date) {
  const start = minuteOfDay(event.happenedAt, me.timezone);
  if (event.source === "commits") day.commits.push(start);
  if (event.source !== "calendar" || !event.endedAt || event.happenedAt <= now) return;
  const minutes = length(event.happenedAt, event.endedAt);
  if (overlapWith(day.blocks, start, minutes)) return;
  const billable = project?.billable ?? true;
  day.blocks.push({
    ...belongsTo(project, client),
    id: event.id,
    kind: "planned",
    start,
    minutes,
    chargeMinutes: roundUp(minutes, step),
    billable,
    rateCents: billable ? (rateCents ?? 0) : 0,
    note: event.title,
    source: "From your calendar",
    billed: false,
  });
}

type Dated = { date: string; block: Block };

async function loggedBlocks(tx: Tx, me: Me, from: string, to: string, now: Date): Promise<Dated[]> {
  const rows = await tx
    .select({
      entry: timeEntries,
      project: projects,
      client: clients,
      task: { id: tasks.id, name: tasks.name },
      step: terms.step,
      billed: isBilled,
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(tasks, eq(tasks.id, timeEntries.taskId))
    .where(and(gte(timeEntries.workDate, from), lte(timeEntries.workDate, to)))
    .orderBy(asc(timeEntries.startedAt), asc(timeEntries.createdAt));
  return rows.map(({ entry, project, client, task, step, billed }) => {
    const start = entry.startedAt && minuteOfDay(entry.startedAt, me.timezone);
    const running = entry.minutes === null;
    const minutes = entry.minutes ?? length(entry.startedAt ?? now, now);
    return {
      date: entry.workDate,
      block: {
        ...belongsTo(project, client),
        id: entry.id,
        kind: running ? "running" : "done",
        start,
        minutes,
        chargeMinutes: entry.chargeMinutes ?? roundUp(minutes, step),
        billable: entry.billable,
        rateCents: entry.billable ? entry.rateCents : 0,
        note: entry.note,
        source: running ? `Since ${formatClock(start ?? 0)}` : entry.sourceLabel,
        billed,
        task,
      },
    };
  });
}

async function missingBlocks(tx: Tx, me: Me, from: string, to: string): Promise<Dated[]> {
  const rows = await tx
    .select({ draft: suggestions, project: projects, client: clients, ...terms })
    .from(suggestions)
    .leftJoin(projects, eq(projects.id, suggestions.projectId))
    .leftJoin(clients, eq(clients.id, projects.clientId))
    .where(and(isNull(suggestions.decision), gte(suggestions.workDate, from), lte(suggestions.workDate, to)));
  return rows.map(({ draft, project, client, rateCents, step }) => ({
    date: draft.workDate,
    block: {
      ...belongsTo(project, client),
      id: draft.id,
      kind: "missing",
      start: minuteOfDay(draft.startedAt, me.timezone),
      minutes: length(draft.startedAt, draft.endedAt),
      chargeMinutes: roundUp(length(draft.startedAt, draft.endedAt), step),
      billable: project?.billable ?? true,
      rateCents: project?.billable ? (rateCents ?? 0) : 0,
      note: draft.note,
      source: draft.sourceLabel,
      billed: false,
    },
  }));
}

function eventsBetween(tx: Tx, me: Me, from: string, to: string) {
  return tx
    .select({ event: activity, project: projects, client: clients, ...terms })
    .from(activity)
    .leftJoin(projects, eq(projects.id, activity.projectId))
    .leftJoin(clients, eq(clients.id, projects.clientId))
    .where(
      and(
        gte(activity.happenedAt, instantAt(from, 0, me.timezone)),
        lte(activity.happenedAt, instantAt(addDays(to, 1), 0, me.timezone)),
      ),
    )
    .orderBy(asc(activity.happenedAt));
}
