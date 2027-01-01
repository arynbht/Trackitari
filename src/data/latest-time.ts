import { and, count, desc, eq, isNotNull, sql } from "drizzle-orm";
import { blockAmount, type Block } from "@/domain/day";
import { minuteOfDay } from "@/domain/time";
import type { Tx } from "./db";
import type { Me } from "./me";
import { clients, projects, timeEntries } from "./schema";
import { isBilled } from "./unbilled";

/** Where some time stands on its way to being paid for. */
export type Standing = "free" | "open" | "billed";

export type LatestEntry = {
  date: string;
  /** What the window that changes time needs. */
  block: Block;
  /** What the client is charged. */
  cents: number;
  standing: Standing;
};

export type LatestTime = { entries: LatestEntry[]; count: number };

/** The last finished time on a client or one of their projects. */
export async function latestTime(
  tx: Tx,
  me: Me,
  which: { clientId: string } | { projectId: string },
  most: number,
): Promise<LatestTime> {
  const chosen = and(
    isNotNull(timeEntries.minutes),
    "clientId" in which ? eq(projects.clientId, which.clientId) : eq(timeEntries.projectId, which.projectId),
  );
  const rows = await tx
    .select({ entry: timeEntries, project: projects, client: clients, billed: isBilled })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .where(chosen)
    .orderBy(
      desc(timeEntries.workDate),
      sql`${timeEntries.startedAt} desc nulls last`,
      desc(timeEntries.createdAt),
      desc(timeEntries.id),
    )
    .limit(most);
  const [all] = await tx
    .select({ entries: count() })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .where(chosen);
  const entries = rows.map(({ entry, project, client, billed }): LatestEntry => {
    const block: Block = {
      id: entry.id,
      kind: "done",
      projectId: entry.projectId,
      projectName: project.name,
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
    };
    const standing = standingOf(entry.billable, billed, project.fixedCents);
    return { date: entry.workDate, block, cents: blockAmount(block), standing };
  });
  return { entries, count: all?.entries ?? 0 };
}

function standingOf(billable: boolean, billed: boolean, fixedCents: number | null): Standing {
  if (billed) return "billed";
  return billable && fixedCents === null ? "open" : "free";
}
