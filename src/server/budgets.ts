import "server-only";
import { and, asc, eq, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/client";
import { clients, expenses, projects, tasks, timeEntries } from "@/db/schema";
import type { Budget, ProjectWork } from "@/domain/budget";
import { formatMoney } from "@/domain/money";
import { formatMinutes, localDate } from "@/domain/time";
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

export type UsedBudget = {
  projectId: string;
  projectName: string;
  clientId: string;
  clientName: string;
  monthly: boolean;
  /** 100 when all of it is gone. */
  percent: number;
  /** In the budget's own terms: "5:00" of "4:00 a month", or "$1,200" of "$1,000". */
  used: string;
  budget: string;
};

/** Every open project with a budget, and how much of it is gone. A monthly one counts from `monthFrom`. */
export async function budgetsUsed(
  tx: Db,
  { workspaceId, currency, monthFrom }: { workspaceId: string; currency: string; monthFrom: string },
): Promise<UsedBudget[]> {
  const counts = (day: SQL) => sql`(${projects.budgetEvery} = 'once' or ${day} >= ${monthFrom}::date)`;
  const sum = (value: SQL, from: SQL) => sql<number>`(select coalesce(sum(${value}), 0) ${from})`.mapWith(Number);
  const rows = await tx
    .select({
      project: projects,
      clientName: clients.name,
      minutes: sum(
        sql`t.minutes`,
        sql`from public.time_entries t where t.project_id = ${projects.id} and ${counts(sql`t.work_date`)}`,
      ),
      charged: sum(
        sql`round(t.charge_minutes::numeric * t.rate_cents / 60)`,
        sql`from public.time_entries t
          where t.project_id = ${projects.id} and t.billable and t.minutes is not null and ${counts(sql`t.work_date`)}`,
      ),
      spent: sum(
        sql`e.amount_cents`,
        sql`from public.expenses e where e.project_id = ${projects.id} and e.billable and ${counts(sql`e.spent_on`)}`,
      ),
    })
    .from(projects)
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .where(
      and(
        eq(projects.workspaceId, workspaceId),
        isNull(projects.archivedAt),
        or(isNotNull(projects.budgetMinutes), isNotNull(projects.budgetCents)),
      ),
    )
    .orderBy(asc(clients.name), asc(projects.name));
  return rows.map(({ project, clientName, minutes, charged, spent }) => {
    const { budgetMinutes, budgetCents } = project;
    const monthly = project.budgetEvery === "month";
    const [used, limit, say] =
      budgetMinutes === null
        ? [charged + spent, budgetCents ?? 0, (cents: number) => formatMoney(cents, currency)]
        : [minutes, budgetMinutes, formatMinutes];
    return {
      projectId: project.id,
      projectName: project.name,
      clientId: project.clientId,
      clientName,
      monthly,
      percent: limit ? (used * 100) / limit : 0,
      used: say(used),
      budget: monthly ? `${say(limit)} a month` : say(limit),
    };
  });
}
