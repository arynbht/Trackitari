import { and, asc, eq, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import { budgetUse, type Budget, type ProjectWork } from "@/domain/budget";
import { addDays, localDate } from "@/domain/time";
import type { Tx } from "./db";
import type { Me } from "./me";
import { expenseLines, expenses, projects, tasks, timeEntries } from "./schema";
import { entryCents } from "./unbilled";

type Agreed = Pick<typeof projects.$inferSelect, "budgetMinutes" | "budgetCents" | "budgetEvery" | "fixedCents">;

export function budgetOf({ budgetMinutes, budgetCents, budgetEvery: every, fixedCents }: Agreed): Budget {
  if (budgetMinutes !== null) return { kind: "hours", minutes: budgetMinutes, every };
  if (fixedCents !== null) return { kind: "price", cents: fixedCents };
  return budgetCents !== null ? { kind: "money", cents: budgetCents, every } : { kind: "none" };
}

/** The day this month started where the person is. A monthly budget counts from it. */
export const monthStart = (me: Me, now: Date): string => `${localDate(now, me.timezone).slice(0, 7)}-01`;

/** What an hour on a project is billed at. */
export const usualRate = sql<number>`(select rate_cents from project_terms where project_id = ${projects.id})`;

type Which = { clientId: string } | { projectId: string } | { workedSince: string };

function chosenBy(which: Which): SQL | undefined {
  if ("clientId" in which) return eq(projects.clientId, which.clientId);
  if ("projectId" in which) return eq(projects.id, which.projectId);
  return and(
    isNull(projects.archivedAt),
    sql`${projects.id} in (select project_id from time_entries where work_date >= ${which.workedSince}
      union select project_id from expenses where spent_on >= ${which.workedSince})`,
  );
}

/** Every project of a client, one project, or those in hand that were worked on lately, against their budgets. */
export async function projectsWork(tx: Tx, me: Me, now: Date, which: Which): Promise<Map<string, ProjectWork>> {
  const chosen = chosenBy(which);
  const rows = await tx.select({ project: projects, rateCents: usualRate }).from(projects).where(chosen);
  const time = await timeOf(tx, monthStart(me, now), chosen);
  const spent = await spentOn(tx, monthStart(me, now), chosen);
  const planned = await tasksByProject(tx, chosen);
  return new Map(
    rows.map(({ project, rateCents }) => {
      const budget = budgetOf(project);
      const monthly = "every" in budget && budget.every === "month";
      const logged = time.get(project.id) ?? NOTHING;
      const back = spent.get(project.id) ?? { cents: 0, monthCents: 0 };
      const expenseCents = monthly ? back.monthCents : back.cents;
      return [
        project.id,
        {
          name: project.name,
          finished: project.archivedAt !== null,
          budget,
          minutes: monthly ? logged.monthMinutes : logged.minutes,
          cents: (monthly ? logged.monthCents : logged.cents) + expenseCents,
          expenseCents,
          allMinutes: logged.minutes,
          rateCents,
          tasks: (planned.get(project.id) ?? []).map((task) => ({ ...task, rateCents })),
        },
      ];
    }),
  );
}

/** How long a project can rest before its budget is no news. */
const LATELY = 14;

export type BudgetAlert = { projectId: string; name: string; used: number; says: string };

/** The projects in hand that have used 80% of their budget or more, the fullest first. */
export async function budgetAlerts(tx: Tx, me: Me, now: Date): Promise<BudgetAlert[]> {
  const work = await projectsWork(tx, me, now, { workedSince: addDays(localDate(now, me.timezone), -LATELY) });
  return [...work]
    .flatMap(([projectId, project]) => {
      const use = budgetUse(project, me.currency);
      return use ? [{ projectId, name: project.name, ...use }] : [];
    })
    .sort((a, b) => b.used - a.used || a.name.localeCompare(b.name));
}

type Counted = { minutes: number; cents: number; monthMinutes: number; monthCents: number };
const NOTHING: Counted = { minutes: 0, cents: 0, monthMinutes: 0, monthCents: 0 };

const total = (value: SQL | typeof timeEntries.minutes, when: SQL) =>
  sql<number>`coalesce(sum(${value}) filter (where ${when}), 0)`;

async function timeOf(tx: Tx, monthFrom: string, chosen: SQL | undefined): Promise<Map<string, Counted>> {
  const inMonth = sql`${timeEntries.workDate} >= ${monthFrom}`;
  const billable = sql`${timeEntries.billable}`;
  const rows = await tx
    .select({
      id: timeEntries.projectId,
      minutes: sql<number>`sum(${timeEntries.minutes})`,
      cents: total(entryCents, billable),
      monthMinutes: total(timeEntries.minutes, inMonth),
      monthCents: total(entryCents, sql`${billable} and ${inMonth}`),
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .where(and(chosen, isNotNull(timeEntries.minutes)))
    .groupBy(timeEntries.projectId);
  return new Map(rows.map(({ id, ...row }) => [id, row]));
}

/**
 * A budget in money is what the client agreed to pay, so what they pay back counts against it, with the
 * percentage on top. A cost the person keeps doesn't.
 */
async function spentOn(tx: Tx, monthFrom: string, chosen: SQL | undefined) {
  const rows = await tx
    .select({
      id: projects.id,
      cents: sql<number>`sum(${expenseLines.chargeCents})`,
      monthCents: sql<number>`coalesce(sum(${expenseLines.chargeCents}) filter (where ${expenses.spentOn} >= ${monthFrom}), 0)`,
    })
    .from(expenses)
    .innerJoin(expenseLines, eq(expenseLines.expenseId, expenses.id))
    .innerJoin(projects, eq(projects.id, expenses.projectId))
    .where(and(chosen, eq(expenses.billable, true)))
    .groupBy(projects.id);
  return new Map(rows.map(({ id, ...row }) => [id, row]));
}

async function tasksByProject(tx: Tx, chosen: SQL | undefined) {
  const rows = await tx
    .select({
      projectId: tasks.projectId,
      estimateMinutes: tasks.estimateMinutes,
      doneAt: tasks.doneAt,
      minutes: sql<number>`coalesce(sum(${timeEntries.minutes}), 0)`,
    })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .leftJoin(timeEntries, eq(timeEntries.taskId, tasks.id))
    .where(chosen)
    .groupBy(tasks.id)
    .orderBy(asc(tasks.position));
  const byProject = new Map<string, { estimateMinutes: number | null; minutes: number; done: boolean }[]>();
  for (const { projectId, doneAt, ...task } of rows) {
    byProject.set(projectId, [...(byProject.get(projectId) ?? []), { ...task, done: doneAt !== null }]);
  }
  return byProject;
}
