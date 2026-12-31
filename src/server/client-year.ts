import "server-only";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, max, gt, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import {
  billedTime,
  clientLinks,
  expenses,
  invoiceLines,
  invoiceTotals,
  payments,
  projects,
  recurringInvoices,
  timeEntries,
  workspaces,
} from "@/db/schema";
import { firstMonth, usualDays, type MonthWork, type TimeState } from "@/domain/client-sky";
import { daysBetween, localDate } from "@/domain/time";
import { worth } from "./budgets";
import { now } from "./clock";
import type { Member } from "./member";

/** A client's last twelve months of finished time, by what became of it. A member sees only their own hours. */
export async function monthsOf(tx: Db, member: Member, clientId: string, today: string): Promise<MonthWork[]> {
  const state = member.canManage
    ? sql<TimeState>`case
        when not ${timeEntries.billable} then 'free'
        when ${invoiceTotals.sentAt} is null then 'open'
        when ${invoiceTotals.status} = 'paid' then 'paid'
        else 'sent' end`
    : sql<TimeState>`'free'`;
  const ifShown = (value: ReturnType<typeof sql>) =>
    member.canManage ? sql<number>`${value}`.mapWith(Number) : sql<number>`0`.mapWith(Number);
  return tx
    .select({
      month: sql<string>`to_char(${timeEntries.workDate}, 'YYYY-MM')`,
      state,
      rateCents: ifShown(sql`case when ${timeEntries.billable} then ${timeEntries.rateCents} else 0 end`),
      minutes: sql<number>`sum(${timeEntries.minutes})`.mapWith(Number),
      cents: ifShown(sql`coalesce(sum(${worth}) filter (where ${timeEntries.billable}), 0)`),
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .leftJoin(billedTime, and(eq(billedTime.timeEntryId, timeEntries.id), isNull(billedTime.releasedAt)))
    .leftJoin(invoiceTotals, eq(invoiceTotals.invoiceId, billedTime.invoiceId))
    .where(
      and(
        eq(timeEntries.workspaceId, member.workspaceId),
        eq(projects.clientId, clientId),
        isNotNull(timeEntries.minutes),
        gte(timeEntries.workDate, `${firstMonth(today)}-01`),
      ),
    )
    .groupBy(sql`1`, sql`2`, sql`3`);
}

export type YearFacts = {
  minutes: number;
  /** Billable time and what was spent for them. */
  earnedCents: number;
  paidCents: number;
  /** Sent and not paid yet, whatever year it is from. */
  owedCents: number;
  /** Null until they have paid something in full. */
  paysInDays: number | null;
};

/** This calendar year with one client. Null for a member. */
export async function yearOf(tx: Db, member: Member, clientId: string, bills: Bill[]): Promise<YearFacts | null> {
  if (!member.canManage) return null;
  const from = `${localDate(now(), member.timezone).slice(0, 4)}-01-01`;
  const [time] = await tx
    .select({
      minutes: sql<number>`coalesce(sum(${timeEntries.minutes}), 0)`.mapWith(Number),
      cents: sql<number>`coalesce(sum(${worth}) filter (where ${timeEntries.billable}), 0)`.mapWith(Number),
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .where(and(eq(projects.clientId, clientId), isNotNull(timeEntries.minutes), gte(timeEntries.workDate, from)));
  const [spent] = await tx
    .select({ cents: sql<number>`coalesce(sum(${expenses.amountCents}), 0)`.mapWith(Number) })
    .from(expenses)
    .innerJoin(projects, eq(projects.id, expenses.projectId))
    .where(and(eq(projects.clientId, clientId), eq(expenses.billable, true), gte(expenses.spentOn, from)));
  const [paid] = await tx
    .select({ cents: sql<number>`coalesce(sum(${payments.amountCents}), 0)`.mapWith(Number) })
    .from(payments)
    .innerJoin(invoiceTotals, eq(invoiceTotals.invoiceId, payments.invoiceId))
    .where(and(eq(invoiceTotals.clientId, clientId), gte(payments.receivedOn, from)));
  const owed = bills.filter((bill) => bill.status === "sent" || bill.status === "overdue");
  return {
    minutes: time?.minutes ?? 0,
    earnedCents: (time?.cents ?? 0) + (spent?.cents ?? 0),
    paidCents: paid?.cents ?? 0,
    owedCents: owed.reduce((sum, bill) => sum + bill.balanceCents, 0),
    paysInDays: usualDays(bills.flatMap((bill) => bill.paidInDays ?? []).slice(0, 12)),
  };
}

export type BillStatus = "draft" | "sent" | "overdue" | "paid" | "void" | "credit";

export type Bill = {
  id: string;
  number: string | null;
  issueDate: string;
  dueDate: string;
  totalCents: number;
  balanceCents: number;
  currency: string;
  status: BillStatus;
  /** Hours on it, or zero for one that bills something else. */
  minutes: number;
  /** Days from its date to the last payment, once it is paid. */
  paidInDays: number | null;
};

/** Everything a client was sent, credits too, the newest first and drafts on top. */
export async function billsOf(tx: Db, member: Member, clientId: string): Promise<Bill[]> {
  if (!member.canManage) return [];
  const { invoiceId, number, issueDate, dueDate, totalCents, balanceCents, currency, status } = invoiceTotals;
  const rows = await tx
    .select({
      id: invoiceId,
      number,
      issueDate,
      dueDate,
      totalCents,
      balanceCents,
      currency,
      status: sql<BillStatus>`${status}`,
    })
    .from(invoiceTotals)
    .where(and(eq(invoiceTotals.workspaceId, member.workspaceId), eq(invoiceTotals.clientId, clientId)))
    .orderBy(sql`${invoiceTotals.sentAt} desc nulls first`, desc(number));
  if (!rows.length) return [];
  const ids = rows.map((row) => row.id);
  const hours = await tx
    .select({
      id: invoiceLines.invoiceId,
      minutes: sql<number>`coalesce(sum(${invoiceLines.minutes}), 0)`.mapWith(Number),
    })
    .from(invoiceLines)
    .where(inArray(invoiceLines.invoiceId, ids))
    .groupBy(invoiceLines.invoiceId);
  const lastPaid = await tx
    .select({ id: payments.invoiceId, day: max(payments.receivedOn) })
    .from(payments)
    .where(inArray(payments.invoiceId, ids))
    .groupBy(payments.invoiceId);
  return rows.map((row) => {
    const day = lastPaid.find((payment) => payment.id === row.id)?.day;
    return {
      ...row,
      minutes: hours.find((line) => line.id === row.id)?.minutes ?? 0,
      paidInDays: row.status === "paid" && day ? Math.max(0, daysBetween(row.issueDate, day)) : null,
    };
  });
}

export type Usual = {
  rateCents: number | null;
  paymentTermsDays: number;
  /** Null when the workspace doesn't round. */
  roundMinutes: number | null;
};

/** What the workspace does for a client nothing else was agreed with. */
export async function usualTerms(tx: Db, member: Member): Promise<Usual> {
  const [usual] = await tx
    .select({
      rateCents: workspaces.defaultRateCents,
      paymentTermsDays: workspaces.paymentTermsDays,
      roundMinutes: workspaces.roundMinutes,
    })
    .from(workspaces)
    .where(eq(workspaces.id, member.workspaceId));
  if (!usual) throw new Error("The open workspace was not found");
  return member.canManage ? usual : { ...usual, rateCents: null };
}

export type RepeatingBill = { description: string; amountCents: number; every: "week" | "month" | "quarter" | "year" };

export async function repeatingBills(tx: Db, member: Member, clientId: string): Promise<RepeatingBill[]> {
  if (!member.canManage) return [];
  const { description, amountCents, every } = recurringInvoices;
  return tx
    .select({ description, amountCents, every })
    .from(recurringInvoices)
    .where(
      and(
        eq(recurringInvoices.workspaceId, member.workspaceId),
        eq(recurringInvoices.clientId, clientId),
        isNull(recurringInvoices.pausedAt),
      ),
    )
    .orderBy(asc(recurringInvoices.createdAt));
}

/** The last day the newest link to a client's page works, or null when none does. */
export async function linkWorksUntil(tx: Db, member: Member, clientId: string): Promise<string | null> {
  if (!member.canManage) return null;
  const [link] = await tx
    .select({ until: max(clientLinks.expiresAt) })
    .from(clientLinks)
    .where(
      and(
        eq(clientLinks.workspaceId, member.workspaceId),
        eq(clientLinks.clientId, clientId),
        isNull(clientLinks.revokedAt),
        gt(clientLinks.expiresAt, now()),
      ),
    );
  return link?.until ? localDate(link.until, member.timezone) : null;
}
