import "server-only";
import { and, asc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { activityEvents, billedTime, clients, projects, suggestions, tasks, timeEntries } from "@/db/schema";
import { roundUp } from "@/domain/money";
import { overlapWith, type Block, type DayBlocks } from "@/domain/day";
import { addDays, formatClock, instantAt, localDate, minuteOfDay } from "@/domain/time";
import type { Member } from "./member";
import { roundingOf, type StepFor } from "./rounding";

type ProjectRow = typeof projects.$inferSelect | null;
type ClientRow = typeof clients.$inferSelect | null;

const length = (start: Date, end: Date) => Math.max(1, Math.round((end.getTime() - start.getTime()) / 60_000));

const belongsTo = (project: ProjectRow, client: ClientRow) => ({
  projectId: project?.id ?? null,
  projectName: project?.name ?? "",
  clientName: client?.name ?? "",
  color: client?.color ?? "sand",
});

/** What an hour is billed at is between the people who run the workspace and the client. */
const rateFor = (member: Member, billable: boolean, cents: number) => (member.canManage && billable ? cents : 0);

/** One person's days: what they logged, what the app thinks is missing, and what is still to come. */
export async function daysOf(tx: Db, member: Member, from: string, to: string, now: Date): Promise<DayBlocks[]> {
  const days = new Map<string, DayBlocks>();
  for (let date = from; date <= to; date = addDays(date, 1)) days.set(date, { date, blocks: [], commits: [] });

  const stepFor = await roundingOf(tx, member.workspaceId);
  for (const { date, block } of await loggedBlocks(tx, member, from, to, now, stepFor))
    days.get(date)?.blocks.push(block);
  for (const { date, block } of await missingBlocks(tx, member, from, to, stepFor)) days.get(date)?.blocks.push(block);

  for (const row of await eventsBetween(tx, member, from, to)) {
    const day = days.get(localDate(row.event.happenedAt, member.timezone));
    if (day) addEvent(day, row, member, now, stepFor);
  }
  return [...days.values()];
}

type EventRow = Awaited<ReturnType<typeof eventsBetween>>[number];

/** A commit is a dot on the day. A meeting still to come is a planned block, unless its time is taken. */
function addEvent(day: DayBlocks, { event, project, client }: EventRow, member: Member, now: Date, stepFor: StepFor) {
  const start = minuteOfDay(event.happenedAt, member.timezone);
  if (event.source === "github") day.commits.push(start);
  if (event.source !== "calendar" || !event.endedAt || event.happenedAt <= now) return;
  const minutes = length(event.happenedAt, event.endedAt);
  if (overlapWith(day.blocks, start, minutes)) return;
  day.blocks.push({
    ...belongsTo(project, client),
    id: event.id,
    kind: "planned",
    start,
    minutes,
    chargeMinutes: roundUp(minutes, stepFor(client?.id)),
    billable: true,
    rateCents: rateFor(member, true, client?.rateCents ?? 0),
    note: event.title,
    source: "From your calendar",
    billed: false,
  });
}

type Dated = { date: string; block: Block };

async function loggedBlocks(
  tx: Db,
  member: Member,
  from: string,
  to: string,
  now: Date,
  stepFor: StepFor,
): Promise<Dated[]> {
  const rows = await tx
    .select({
      entry: timeEntries,
      project: projects,
      client: clients,
      invoiceId: billedTime.invoiceId,
      task: { id: tasks.id, name: tasks.name },
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(billedTime, and(eq(billedTime.timeEntryId, timeEntries.id), isNull(billedTime.releasedAt)))
    .leftJoin(tasks, eq(tasks.id, timeEntries.taskId))
    .where(
      and(
        eq(timeEntries.workspaceId, member.workspaceId),
        eq(timeEntries.userId, member.userId),
        gte(timeEntries.workDate, from),
        lte(timeEntries.workDate, to),
      ),
    )
    .orderBy(asc(timeEntries.startedAt), asc(timeEntries.createdAt));
  return rows.map(({ entry, project, client, invoiceId, task }) => {
    const start = entry.startedAt && minuteOfDay(entry.startedAt, member.timezone);
    const shared = {
      ...belongsTo(project, client),
      id: entry.id,
      start,
      billable: entry.billable,
      rateCents: rateFor(member, entry.billable, entry.rateCents),
      note: entry.note,
      billed: invoiceId !== null,
      approved: entry.approvedAt !== null,
      task,
    };
    if (entry.minutes !== null) {
      return {
        date: entry.workDate,
        block: {
          ...shared,
          kind: "done",
          minutes: entry.minutes,
          chargeMinutes: entry.chargeMinutes ?? entry.minutes,
          source: entry.sourceLabel,
        },
      };
    }
    const minutes = length(entry.startedAt ?? now, now);
    return {
      date: entry.workDate,
      block: {
        ...shared,
        kind: "running",
        minutes,
        chargeMinutes: roundUp(minutes, stepFor(client.id)),
        source: `Since ${formatClock(start ?? 0)}`,
      },
    };
  });
}

async function missingBlocks(tx: Db, member: Member, from: string, to: string, stepFor: StepFor): Promise<Dated[]> {
  const rate = sql<string | null>`private.rate_for(${member.userId}, ${suggestions.projectId})`;
  const rows = await tx
    .select({ draft: suggestions, project: projects, client: clients, rate })
    .from(suggestions)
    .leftJoin(projects, eq(projects.id, suggestions.projectId))
    .leftJoin(clients, eq(clients.id, projects.clientId))
    .where(
      and(
        eq(suggestions.workspaceId, member.workspaceId),
        eq(suggestions.userId, member.userId),
        isNull(suggestions.decision),
        gte(suggestions.workDate, from),
        lte(suggestions.workDate, to),
      ),
    );
  return rows.map(({ draft, project, client, rate }) => ({
    date: draft.workDate,
    block: {
      ...belongsTo(project, client),
      id: draft.id,
      kind: "missing",
      start: minuteOfDay(draft.startedAt, member.timezone),
      minutes: length(draft.startedAt, draft.endedAt),
      chargeMinutes: roundUp(length(draft.startedAt, draft.endedAt), stepFor(client?.id)),
      billable: project?.billable ?? true,
      rateCents: rateFor(member, project?.billable ?? false, Number(rate ?? 0)),
      note: draft.note,
      source: draft.sourceLabel,
      billed: false,
    },
  }));
}

function eventsBetween(tx: Db, member: Member, from: string, to: string) {
  return tx
    .select({ event: activityEvents, project: projects, client: clients })
    .from(activityEvents)
    .leftJoin(projects, eq(projects.id, activityEvents.projectId))
    .leftJoin(clients, eq(clients.id, projects.clientId))
    .where(
      and(
        eq(activityEvents.workspaceId, member.workspaceId),
        eq(activityEvents.userId, member.userId),
        gte(activityEvents.happenedAt, instantAt(from, 0, member.timezone)),
        lte(activityEvents.happenedAt, instantAt(addDays(to, 1), 0, member.timezone)),
      ),
    )
    .orderBy(asc(activityEvents.happenedAt));
}
