import { and, eq, isNotNull, min, sql } from "drizzle-orm";
import { z } from "zod";
import type { WeekWork } from "@/domain/project-sky";
import { weekStart } from "@/domain/time";
import { usualRate } from "./budgets";
import type { Tx } from "./db";
import { clientOf, projectsOf, type ClientDetails, type ProjectSummary } from "./projects";
import { projects, timeEntries } from "./schema";
import { entryCents } from "./unbilled";

/** One project with its client, or null. `id` comes from the address. */
export async function projectOf(
  tx: Tx,
  id: string,
): Promise<{ project: ProjectSummary; client: ClientDetails } | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const [row] = await tx.select({ clientId: projects.clientId }).from(projects).where(eq(projects.id, id));
  const client = row && (await clientOf(tx, row.clientId));
  if (!client) return null;
  const project = (await projectsOf(tx, client.id)).find((one) => one.id === id);
  return project ? { project, client } : null;
}

/** What was done in each week at each rate, for the picture. `from` leaves out what came before it. */
export async function workByWeek(tx: Tx, projectId: string, from: string | null): Promise<WeekWork[]> {
  const rateCents = sql<number>`case when ${timeEntries.billable} then ${timeEntries.rateCents} else 0 end`;
  const days = await tx
    .select({ day: timeEntries.workDate, minutes: sql<number>`sum(${timeEntries.minutes})`, rateCents })
    .from(timeEntries)
    .where(
      and(
        eq(timeEntries.projectId, projectId),
        isNotNull(timeEntries.minutes),
        from ? sql`${timeEntries.workDate} >= ${from}` : undefined,
      ),
    )
    .groupBy(timeEntries.workDate, rateCents)
    .orderBy(timeEntries.workDate);
  const weeks = new Map<string, WeekWork>();
  for (const { day, minutes, rateCents } of days) {
    const week = weekStart(day);
    const key = `${week} ${rateCents}`;
    weeks.set(key, { week, rateCents, minutes: minutes + (weeks.get(key)?.minutes ?? 0) });
  }
  return [...weeks.values()];
}

export type ProjectMoney = {
  /** Billable time, at what the client is charged. */
  earnedCents: number;
  /** What can go on a bill today. A fixed price counts as what there is to bill. */
  openCents: number;
};

export async function moneyOf(tx: Tx, project: ProjectSummary): Promise<ProjectMoney> {
  const [time] = await tx
    .select({ cents: sql<number>`coalesce(sum(${entryCents}), 0)` })
    .from(timeEntries)
    .where(and(eq(timeEntries.projectId, project.id), eq(timeEntries.billable, true), isNotNull(timeEntries.minutes)));
  const earnedCents = project.fixedCents === null ? (time?.cents ?? 0) : 0;
  return { earnedCents, openCents: project.fixedCents ?? earnedCents };
}

export type Terms = {
  /** What an hour is billed at. */
  rateCents: number;
  /** The first day anyone worked on it. */
  firstDay: string | null;
};

export async function termsOf(tx: Tx, projectId: string): Promise<Terms> {
  const [rate] = await tx.select({ cents: usualRate }).from(projects).where(eq(projects.id, projectId));
  const [worked] = await tx
    .select({ first: min(timeEntries.workDate) })
    .from(timeEntries)
    .where(eq(timeEntries.projectId, projectId));
  return { rateCents: rate?.cents ?? 0, firstDay: worked?.first ?? null };
}
