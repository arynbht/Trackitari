import "server-only";
import { and, asc, eq, isNotNull, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/client";
import { expenses, projects, tasks, timeEntries } from "@/db/schema";
import type { Budget, ProjectWork } from "@/domain/budget";
import { localDate } from "@/domain/time";
import { now } from "./clock";
import type { Member } from "./member";

type Agreed = Pick<typeof projects.$inferSelect, "budgetMinutes" | "budgetCents" | "budgetEvery" | "fixedCents">;

/** What was agreed. Amounts are left out for a member. */
export function budgetOf(
  { budgetMinutes, budgetCents, budgetEvery: every, fixedCents }: Agreed,
  member: Member,
): Budget {
  if (budgetMinutes !== null) return { kind: "hours", minutes: budgetMinutes, every };
  if (!member.canManage) return { kind: "none" };
  if (fixedCents !== null) return { kind: "price", cents: fixedCents };
  return budgetCents !== null ? { kind: "money", cents: budgetCents, every } : { kind: "none" };
}

/** The day this month started where the person is. A monthly budget counts from it. */
export const monthStart = (member: Member): string => `${localDate(now(), member.timezone).slice(0, 7)}-01`;

/** What an hour costs the client. */
export const worth = sql`round(${timeEntries.chargeMinutes}::numeric * ${timeEntries.rateCents} / 60)`;

/**
 * Every project of a client, or one project, against its budget. A budget in dollars counts what the
 * client is charged: billable time, and what was spent for them. A member's numbers are only their own.
 */
export async function projectsWork(
  tx: Db,
  member: Member,
  which: { clientId: string } | { projectId: string },
): Promise<Map<string, ProjectWork>> {
  const chosen = and(
    eq(projects.workspaceId, member.workspaceId),
    "clientId" in which ? eq(projects.clientId, which.clientId) : eq(projects.id, which.projectId),
  );
  const rows = await tx
    .select({ project: projects, rate: sql<string>`private.rate_for(null, ${projects.id})` })
    .from(projects)
    .where(chosen);
  const time = await timeOf(tx, member, chosen);
  const spent = member.canManage ? await spentOf(tx, member, chosen) : new Map<string, Counted>();
  const planned = await tasksByProject(tx, member, chosen);
  return new Map(
    rows.map(({ project, rate }) => {
      const budget = budgetOf(project, member);
      const monthly = "every" in budget && budget.every === "month";
      const logged = time.get(project.id) ?? NOTHING;
      const costs = spent.get(project.id) ?? NOTHING;
      return [
        project.id,
        {
          name: project.name,
          finished: project.archivedAt !== null,
          budget,
          minutes: monthly ? logged.monthMinutes : logged.minutes,
          cents: monthly ? logged.monthCents + costs.monthCents : logged.cents + costs.cents,
          allMinutes: logged.minutes,
          rateCents: member.canManage ? Number(rate) : 0,
          tasks: planned.get(project.id) ?? [],
        },
      ];
    }),
  );
}

type Counted = { minutes: number; cents: number; monthMinutes: number; monthCents: number };
const NOTHING: Counted = { minutes: 0, cents: 0, monthMinutes: 0, monthCents: 0 };

const total = (value: SQL, when: SQL) => sql<number>`coalesce(sum(${value}) filter (where ${when}), 0)`.mapWith(Number);

async function timeOf(tx: Db, member: Member, chosen?: SQL): Promise<Map<string, Counted>> {
  const inMonth = sql`${timeEntries.workDate} >= ${monthStart(member)}`;
  const billable = member.canManage ? sql`${timeEntries.billable}` : sql`false`;
  const rows = await tx
    .select({
      id: timeEntries.projectId,
      minutes: total(sql`${timeEntries.minutes}`, sql`true`),
      cents: total(worth, billable),
      monthMinutes: total(sql`${timeEntries.minutes}`, inMonth),
      monthCents: total(worth, sql`${billable} and ${inMonth}`),
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .where(and(chosen, isNotNull(timeEntries.minutes)))
    .groupBy(timeEntries.projectId);
  return new Map(rows.map(({ id, ...row }) => [id, row]));
}

async function spentOf(tx: Db, member: Member, chosen?: SQL): Promise<Map<string, Counted>> {
  const amount = sql`${expenses.amountCents}`;
  const rows = await tx
    .select({
      id: expenses.projectId,
      cents: total(amount, sql`true`),
      monthCents: total(amount, sql`${expenses.spentOn} >= ${monthStart(member)}`),
    })
    .from(expenses)
    .innerJoin(projects, eq(projects.id, expenses.projectId))
    .where(and(chosen, eq(expenses.billable, true)))
    .groupBy(expenses.projectId);
  return new Map(rows.map(({ id, ...row }) => [id, { ...NOTHING, ...row }]));
}

async function tasksByProject(tx: Db, member: Member, chosen?: SQL) {
  const rows = await tx
    .select({
      projectId: tasks.projectId,
      estimateMinutes: tasks.estimateMinutes,
      doneAt: tasks.doneAt,
      minutes: sql<number>`coalesce(sum(${timeEntries.minutes}), 0)`.mapWith(Number),
      rate: sql<string>`private.rate_for(${tasks.assignedTo}, ${tasks.projectId})`,
    })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .leftJoin(timeEntries, eq(timeEntries.taskId, tasks.id))
    .where(chosen)
    .groupBy(tasks.id)
    .orderBy(asc(tasks.position));
  const byProject = new Map<string, ProjectWork["tasks"]>();
  for (const { projectId, doneAt, rate, ...task } of rows) {
    const work = { ...task, done: doneAt !== null, rateCents: member.canManage ? Number(rate) : 0 };
    byProject.set(projectId, [...(byProject.get(projectId) ?? []), work]);
  }
  return byProject;
}
