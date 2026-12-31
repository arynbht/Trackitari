import "server-only";
import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { billedExpenses, billedTime, clients, expenses, invoiceTotals, projects, timeEntries } from "@/db/schema";
import { daysBetween } from "@/domain/time";

export type Unbilled = { clientId: string; clientName: string; color: string; minutes: number; cents: number };

/** Hours are billed once someone has approved them. Owners and managers, while they are that, answer for their own. */
export const isApproved = sql`(${timeEntries.approvedAt} is not null or exists (
  select 1 from public.memberships m
  where m.workspace_id = ${timeEntries.workspaceId} and m.user_id = ${timeEntries.userId} and m.role <> 'member'
))`;

/**
 * What can be billed now, by client: finished billable time and expenses on no live invoice. The largest
 * first. A fixed price isn't in it, because only a person can say when that is due.
 */
export async function unbilledByClient(tx: Db, workspaceId: string): Promise<Unbilled[]> {
  const time = tx
    .select({
      projectId: timeEntries.projectId,
      minutes: timeEntries.minutes,
      cents: sql<number>`round(${timeEntries.chargeMinutes}::numeric * ${timeEntries.rateCents} / 60)`.as("cents"),
    })
    .from(timeEntries)
    .innerJoin(projects, and(eq(projects.id, timeEntries.projectId), isNull(projects.fixedCents)))
    .leftJoin(billedTime, and(eq(billedTime.timeEntryId, timeEntries.id), isNull(billedTime.releasedAt)))
    .where(
      and(
        eq(timeEntries.workspaceId, workspaceId),
        eq(timeEntries.billable, true),
        isNotNull(timeEntries.minutes),
        isNull(billedTime.id),
        isApproved,
      ),
    );
  const spent = tx
    .select({
      projectId: expenses.projectId,
      minutes: sql<number>`0`,
      cents: sql<number>`${expenses.amountCents}::numeric`,
    })
    .from(expenses)
    .leftJoin(billedExpenses, and(eq(billedExpenses.expenseId, expenses.id), isNull(billedExpenses.releasedAt)))
    .where(and(eq(expenses.workspaceId, workspaceId), eq(expenses.billable, true), isNull(billedExpenses.id)));
  const work = time.unionAll(spent).as("work");
  const cents = sql<number>`sum(${work.cents})`.mapWith(Number);
  return tx
    .select({
      clientId: clients.id,
      clientName: clients.name,
      color: clients.color,
      minutes: sql<number>`sum(${work.minutes})`.mapWith(Number),
      cents,
    })
    .from(work)
    .innerJoin(projects, eq(projects.id, work.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .groupBy(clients.id)
    .orderBy(desc(cents), asc(clients.name));
}

export type LateInvoice = { invoiceId: string; clientName: string; days: number; balanceCents: number };

export async function lateInvoices(tx: Db, workspaceId: string, today: string): Promise<LateInvoice[]> {
  const rows = await tx
    .select({
      invoiceId: invoiceTotals.invoiceId,
      clientName: clients.name,
      dueDate: invoiceTotals.dueDate,
      balanceCents: invoiceTotals.balanceCents,
    })
    .from(invoiceTotals)
    .innerJoin(clients, eq(clients.id, invoiceTotals.clientId))
    .where(and(eq(invoiceTotals.workspaceId, workspaceId), eq(invoiceTotals.status, "overdue")))
    .orderBy(asc(invoiceTotals.dueDate));
  return rows.map(({ dueDate, ...invoice }) => ({ ...invoice, days: daysBetween(dueDate, today) }));
}
