import "server-only";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { billedTime, clients, invoiceTotals, projects, timeEntries } from "@/db/schema";
import { daysBetween } from "@/domain/time";

export type Unbilled = { clientId: string; clientName: string; color: string; minutes: number; cents: number };

/** Finished, billable time that is on no live invoice, by client. The largest first. */
export async function unbilledByClient(tx: Db, workspaceId: string): Promise<Unbilled[]> {
  const cents = sql<number>`sum(round(${timeEntries.minutes}::numeric * ${timeEntries.rateCents} / 60))`.mapWith(
    Number,
  );
  return tx
    .select({
      clientId: clients.id,
      clientName: clients.name,
      color: clients.color,
      minutes: sql<number>`sum(${timeEntries.minutes})`.mapWith(Number),
      cents,
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(billedTime, and(eq(billedTime.timeEntryId, timeEntries.id), isNull(billedTime.releasedAt)))
    .where(
      and(
        eq(timeEntries.workspaceId, workspaceId),
        eq(timeEntries.billable, true),
        sql`${timeEntries.minutes} is not null`,
        isNull(billedTime.timeEntryId),
      ),
    )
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
