import { and, asc, eq, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import type { Tx } from "../db";
import type { Me } from "../me";
import { clients, invoiceLines, invoices, projects, timeEntries } from "../schema";

/** What work was for. A line the person wrote on an invoice has a client and no project. */
export type Work = {
  clientId: string;
  clientName: string;
  color: string;
  projectId: string | null;
  projectName: string | null;
};

export type NumberedLine = Work & {
  id: string;
  invoiceId: string;
  issueDate: string;
  workDate: string | null;
  timeEntryId: string | null;
  expenseId: string | null;
  priceOf: string | null;
  description: string;
  minutes: number | null;
  rateCents: number | null;
  amountCents: number;
  discountCents: number;
};

/** The project a line bills. Its heading is the project as it was called, for a line that names no more. */
const projectOfLine = sql`case when ${invoiceLines.expenseId} is not null
  then (select e.project_id from expenses e where e.id = ${invoiceLines.expenseId})
  else coalesce(${timeEntries.projectId}, ${invoiceLines.priceOf}, (
    select e.project_id from estimates e join estimate_lines l on l.estimate_id = e.id
    where l.id = ${invoiceLines.estimateLineId}), (
    select p.id from projects p where p.client_id = ${invoices.clientId} and p.name = ${invoiceLines.heading})) end`;

/** The lines of invoices that count, in the currency the person uses. */
export async function numberedLines(tx: Tx, me: Me, which: SQL | undefined): Promise<NumberedLine[]> {
  const rows = await tx
    .select({
      id: invoiceLines.id,
      invoiceId: invoices.id,
      issueDate: sql<string>`${invoices.issueDate}`,
      workDate: invoiceLines.workDate,
      timeEntryId: invoiceLines.timeEntryId,
      expenseId: invoiceLines.expenseId,
      priceOf: invoiceLines.priceOf,
      description: invoiceLines.description,
      minutes: invoiceLines.minutes,
      rateCents: invoiceLines.rateCents,
      amountCents: invoiceLines.amountCents,
      discountCents: invoices.discountCents,
      clientId: clients.id,
      clientName: clients.name,
      color: clients.color,
      projectId: sql<string | null>`${projects.id}`,
      projectName: sql<string | null>`${projects.name}`,
    })
    .from(invoiceLines)
    .innerJoin(invoices, eq(invoices.id, invoiceLines.invoiceId))
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .leftJoin(timeEntries, eq(timeEntries.id, invoiceLines.timeEntryId))
    .leftJoin(projects, sql`${projects.id} = ${projectOfLine}`)
    .where(and(isNotNull(invoices.issuedAt), isNull(invoices.voidedAt), eq(invoices.currency, me.currency), which))
    .orderBy(asc(invoices.issueDate), asc(invoices.number), asc(invoiceLines.position));
  return rows;
}
