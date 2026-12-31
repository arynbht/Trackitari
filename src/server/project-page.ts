import "server-only";
import { and, desc, eq, inArray, isNotNull, isNull, min, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import {
  automations,
  billedExpenses,
  billedPrices,
  billedTime,
  estimates,
  expenses,
  invoiceLines,
  invoices,
  profiles,
  projects,
  timeEntries,
} from "@/db/schema";
import type { WeekWork } from "@/domain/project-sky";
import { ruleOf } from "@/domain/rules";
import { localDate } from "@/domain/time";
import { worth } from "./budgets";
import type { Member } from "./member";
import { clientOf, projectsOf, type ClientDetails, type ProjectSummary } from "./projects";
import { nameOf } from "./teammates";
import { isApproved } from "./unbilled";

/** One project with its client, or null. `id` comes from the address bar. */
export async function projectOf(
  tx: Db,
  member: Member,
  id: string,
): Promise<{ project: ProjectSummary; client: ClientDetails } | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const [row] = await tx
    .select({ clientId: projects.clientId })
    .from(projects)
    .where(and(eq(projects.id, id), eq(projects.workspaceId, member.workspaceId)));
  const client = row && (await clientOf(tx, member, row.clientId));
  if (!client) return null;
  const project = (await projectsOf(tx, member, client.id)).find((one) => one.id === id);
  return project ? { project, client } : null;
}

/** What each person did in each week, for the picture. `from` leaves out what came before it. */
export async function workByWeek(tx: Db, member: Member, projectId: string, from: string | null): Promise<WeekWork[]> {
  const week = sql<string>`to_char(date_trunc('week', ${timeEntries.workDate}), 'YYYY-MM-DD')`;
  const rate = member.canManage
    ? sql<number>`case when ${timeEntries.billable} then ${timeEntries.rateCents} else 0 end`.mapWith(Number)
    : sql<number>`0`.mapWith(Number);
  return tx
    .select({
      week,
      userId: timeEntries.userId,
      name: nameOf,
      minutes: sql<number>`sum(${timeEntries.minutes})`.mapWith(Number),
      rateCents: rate,
    })
    .from(timeEntries)
    .leftJoin(profiles, eq(profiles.id, timeEntries.userId))
    .where(
      and(
        eq(timeEntries.workspaceId, member.workspaceId),
        eq(timeEntries.projectId, projectId),
        isNotNull(timeEntries.minutes),
        from ? sql`${timeEntries.workDate} >= ${from}` : undefined,
      ),
    )
    .groupBy(sql`1`, timeEntries.userId, profiles.id, sql`5`)
    .orderBy(sql`1`);
}

export type PersonWork = {
  userId: string;
  name: string;
  minutes: number;
  cents: number;
  /** The lowest and highest rate of their billable time. Null when none of it is billable. */
  rates: { low: number; high: number } | null;
};

/** Who worked on a project, the most time first. Only for owners and managers. */
export async function peopleOn(tx: Db, member: Member, projectId: string): Promise<PersonWork[]> {
  if (!member.canManage) return [];
  const { rateCents, billable } = timeEntries;
  const minutes = sql<number>`sum(${timeEntries.minutes})`.mapWith(Number);
  const rows = await tx
    .select({
      userId: timeEntries.userId,
      name: nameOf,
      minutes,
      cents: sql<number>`coalesce(sum(${worth}) filter (where ${billable}), 0)`.mapWith(Number),
      low: sql<string | null>`min(${rateCents}) filter (where ${billable})`,
      high: sql<string | null>`max(${rateCents}) filter (where ${billable})`,
    })
    .from(timeEntries)
    .leftJoin(profiles, eq(profiles.id, timeEntries.userId))
    .where(
      and(
        eq(timeEntries.workspaceId, member.workspaceId),
        eq(timeEntries.projectId, projectId),
        isNotNull(timeEntries.minutes),
      ),
    )
    .groupBy(timeEntries.userId, profiles.id)
    .orderBy(desc(minutes));
  return rows.map(({ low, high, ...row }) => ({
    ...row,
    rates: low === null || high === null ? null : { low: Number(low), high: Number(high) },
  }));
}

export type OnInvoice = { invoiceId: string; number: string | null; cents: number };

export type ProjectMoney = {
  /** Billable time, at what the client is charged. */
  earnedCents: number;
  /** What was spent for the client and goes on their bill. */
  spentCents: number;
  /** The live invoices that have some of it, the newest first. */
  invoices: OnInvoice[];
  /** What can go on a bill today. */
  openCents: number;
  /** The fixed price is on no invoice yet. */
  priceIsOpen: boolean;
  /** Someone still has to approve this time before it can be billed. */
  waitingCents: number;
};

/** Where a project's money is. Null for a member. A fixed price counts as what there is to bill. */
export async function moneyOf(tx: Db, member: Member, project: ProjectSummary): Promise<ProjectMoney | null> {
  if (!member.canManage) return null;
  const cents = (sum: ReturnType<typeof sql>) => sql<number>`coalesce(sum(${sum}), 0)`.mapWith(Number);
  const all = await tx
    .select({ invoiceId: billedTime.invoiceId, approved: sql<boolean>`${isApproved}`, cents: cents(worth) })
    .from(timeEntries)
    .leftJoin(billedTime, and(eq(billedTime.timeEntryId, timeEntries.id), isNull(billedTime.releasedAt)))
    .where(and(eq(timeEntries.projectId, project.id), eq(timeEntries.billable, true), isNotNull(timeEntries.minutes)))
    .groupBy(sql`1`, sql`2`);
  const spent = await tx
    .select({ invoiceId: billedExpenses.invoiceId, cents: cents(sql`${expenses.amountCents}`) })
    .from(expenses)
    .leftJoin(billedExpenses, and(eq(billedExpenses.expenseId, expenses.id), isNull(billedExpenses.releasedAt)))
    .where(and(eq(expenses.projectId, project.id), eq(expenses.billable, true)))
    .groupBy(sql`1`);
  const [billedPrice] = await tx
    .select({ invoiceId: billedPrices.invoiceId, cents: invoiceLines.amountCents })
    .from(billedPrices)
    .leftJoin(invoiceLines, eq(invoiceLines.id, billedPrices.lineId))
    .where(and(eq(billedPrices.projectId, project.id), isNull(billedPrices.releasedAt)));
  // The price is billed instead of the hours, except those that were on an invoice before there was one.
  const time = project.fixedCents ? all.filter((row) => row.invoiceId !== null) : all;
  // It can be changed on the draft, and then that is what the client pays.
  const priced = billedPrice?.cents ?? project.fixedCents;
  const price = priced ? [{ invoiceId: billedPrice?.invoiceId ?? null, cents: priced }] : [];
  const sum = (rows: { cents: number }[]) => rows.reduce((total, row) => total + row.cents, 0);
  const waiting = time.filter((row) => row.invoiceId === null && !row.approved);
  const ready = [...time.filter((row) => !waiting.includes(row)), ...spent, ...price];
  return {
    earnedCents: sum(time),
    spentCents: sum(spent),
    invoices: await numbered(tx, ready),
    openCents: sum(ready.filter((row) => row.invoiceId === null)),
    priceIsOpen: project.fixedCents !== null && !billedPrice,
    waitingCents: sum(waiting),
  };
}

async function numbered(tx: Db, rows: { invoiceId: string | null; cents: number }[]): Promise<OnInvoice[]> {
  const byInvoice = new Map<string, number>();
  for (const { invoiceId, cents } of rows) {
    if (invoiceId) byInvoice.set(invoiceId, (byInvoice.get(invoiceId) ?? 0) + cents);
  }
  if (!byInvoice.size) return [];
  const found = await tx
    .select({ invoiceId: invoices.id, number: invoices.number })
    .from(invoices)
    .where(inArray(invoices.id, [...byInvoice.keys()]))
    .orderBy(sql`${invoices.sentAt} desc nulls first`);
  return found.map((row) => ({ ...row, cents: byInvoice.get(row.invoiceId) ?? 0 }));
}

export type Terms = {
  /** What an hour is billed at for someone without a rate of their own here. */
  rateCents: number;
  /** The first day anyone worked on it. */
  firstDay: string | null;
  /** The estimate it came from, once the client accepted it. */
  estimate: { id: string; acceptedOn: string } | null;
};

export async function termsOf(tx: Db, member: Member, projectId: string): Promise<Terms | null> {
  if (!member.canManage) return null;
  const [rate] = await tx
    .select({ cents: sql<string>`private.rate_for(null, ${projects.id})` })
    .from(projects)
    .where(eq(projects.id, projectId));
  const [worked] = await tx
    .select({ first: min(timeEntries.workDate) })
    .from(timeEntries)
    .where(eq(timeEntries.projectId, projectId));
  const [estimate] = await tx
    .select({ id: estimates.id, acceptedAt: estimates.acceptedAt })
    .from(estimates)
    .where(and(eq(estimates.projectId, projectId), isNotNull(estimates.acceptedAt)))
    .orderBy(desc(estimates.acceptedAt));
  return {
    rateCents: Number(rate?.cents ?? 0),
    firstDay: worked?.first ?? null,
    estimate: estimate?.acceptedAt
      ? { id: estimate.id, acceptedOn: localDate(estimate.acceptedAt, member.timezone) }
      : null,
  };
}

/** The share of a budget at which someone asked to be told, or null. It watches one budget in hours only. */
export async function warnsAt(tx: Db, member: Member, project: ProjectSummary): Promise<number | null> {
  if (!member.canManage || !project.budgetMinutes || project.budgetEvery === "month") return null;
  const rows = await tx
    .select({ trigger: automations.trigger, conditions: automations.conditions, action: automations.action })
    .from(automations)
    .where(
      and(
        eq(automations.workspaceId, member.workspaceId),
        eq(automations.trigger, "project.budget"),
        eq(automations.enabled, true),
      ),
    );
  const shares = rows.flatMap((row) => ruleOf(row)?.atLeast ?? []).filter((share) => share < 100);
  return shares.length ? Math.round((project.budgetMinutes * Math.min(...shares)) / 100) : null;
}

export type CostRow = {
  id: string;
  day: string;
  description: string;
  cents: number;
  billable: boolean;
  receiptId: string | null;
};

/** What was spent on a project, the newest first. Only for owners and managers. */
export async function costsOf(tx: Db, member: Member, projectId: string): Promise<CostRow[]> {
  if (!member.canManage) return [];
  return tx
    .select({
      id: expenses.id,
      day: expenses.spentOn,
      description: expenses.description,
      cents: expenses.amountCents,
      billable: expenses.billable,
      receiptId: expenses.receiptId,
    })
    .from(expenses)
    .where(and(eq(expenses.workspaceId, member.workspaceId), eq(expenses.projectId, projectId)))
    .orderBy(desc(expenses.spentOn), desc(expenses.createdAt));
}
