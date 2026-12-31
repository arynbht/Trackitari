import "server-only";
import { and, asc, between, eq, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { billedExpenses, clients, expenses, invoices, invoiceTotals, payments, projects } from "@/db/schema";
import { csvText, joinCsv, plainAmount } from "@/domain/csv";
import type { Period } from "@/domain/period";
import { Refusal } from "./action";
import type { Member } from "./member";

const asked = z.object({ from: z.iso.date(), to: z.iso.date() }).refine(({ from, to }) => from <= to);

/** The two days in an address, or null when they aren't two days in order. */
export const exportAsked = (params: unknown): Period | null => asked.safeParse(params).data ?? null;

/** One column for each thing a program can be told to read. Every row is one document or one movement. */
const COLUMNS = [
  "Date",
  "Type",
  "Number",
  "For invoice",
  "Client",
  "Project",
  "Description",
  "Due date",
  "Net",
  "Tax",
  "Total",
  "Currency",
  "Method",
  "Status",
] as const;

type Row = Partial<Record<(typeof COLUMNS)[number], string | null>> & { Date: string; Type: string };

/**
 * Invoices and credits by the day on them, payments by the day they came in and expenses by the day
 * they were spent. Money that goes the other way, on a credit or a refund, is below zero, so a column
 * adds up. A voided invoice keeps its number and comes to nothing. A draft isn't in it.
 */
export async function accountingRows(tx: Db, member: Member, period: Period): Promise<Row[]> {
  if (!member.canManage) throw new Refusal("Only owners and managers can export the accounts.");
  const rows = [
    ...(await documents(tx, member, period)),
    ...(await movements(tx, member, period)),
    ...(await costs(tx, member, period)),
  ];
  // Each part is in order already, and a sort keeps the order of rows on the same day.
  return rows.sort((a, b) => a.Date.localeCompare(b.Date));
}

export const accountingCsv = (rows: Row[]): string =>
  joinCsv([[...COLUMNS], ...rows.map((row) => COLUMNS.map((column) => cell(column, row[column] ?? "")))]);

/** The amounts come from this file and may start with a minus. Everything else is somebody's words. */
const cell = (column: string, text: string) => (["Net", "Tax", "Total"].includes(column) ? text : csvText(text));

const STATUS: Record<string, string> = { sent: "Open", overdue: "Late", paid: "Paid", void: "Void", credit: "Credit" };

async function documents(tx: Db, member: Member, { from, to }: Period): Promise<Row[]> {
  const rows = await tx
    .select({
      kind: invoiceTotals.kind,
      number: invoiceTotals.number,
      credits: sql<
        string | null
      >`(select i.number from public.invoices i where i.id = ${invoiceTotals.creditsInvoiceId})`,
      /** A credit says what it is for on its first line. What an invoice is for is on the invoice. */
      reason: sql<string | null>`(select l.description from public.invoice_lines l
        where l.invoice_id = ${invoiceTotals.invoiceId} and ${invoiceTotals.kind} = 'credit' order by l.position limit 1)`,
      issueDate: invoiceTotals.issueDate,
      dueDate: invoiceTotals.dueDate,
      totalCents: invoiceTotals.totalCents,
      taxCents: invoiceTotals.taxCents,
      currency: invoiceTotals.currency,
      status: invoiceTotals.status,
      client: clients.name,
    })
    .from(invoiceTotals)
    .innerJoin(clients, eq(clients.id, invoiceTotals.clientId))
    .where(
      and(
        eq(invoiceTotals.workspaceId, member.workspaceId),
        isNotNull(invoiceTotals.sentAt),
        between(invoiceTotals.issueDate, from, to),
      ),
    )
    .orderBy(asc(invoiceTotals.issueDate), asc(invoiceTotals.sentAt), asc(invoiceTotals.number));
  return rows.map(({ kind, status, totalCents, taxCents, ...row }) => {
    const credit = kind === "credit";
    const sign = status === "void" ? 0 : credit ? -1 : 1;
    return {
      Date: row.issueDate,
      Type: credit ? "Credit note" : "Invoice",
      Number: row.number,
      "For invoice": row.credits,
      Client: row.client,
      Description: row.reason,
      "Due date": credit ? null : row.dueDate,
      ...amounts(sign * (totalCents - taxCents), sign * taxCents),
      Currency: row.currency,
      Status: STATUS[status] ?? status,
    };
  });
}

const amounts = (net: number, tax: number) => ({
  Net: plainAmount(net),
  Tax: plainAmount(tax),
  Total: plainAmount(net + tax),
});

const METHOD: Record<string, string> = {
  card: "Card",
  bank: "Bank transfer",
  check: "Check",
  cash: "Cash",
  other: "Other",
};

async function movements(tx: Db, member: Member, { from, to }: Period): Promise<Row[]> {
  const rows = await tx
    .select({
      receivedOn: payments.receivedOn,
      amountCents: payments.amountCents,
      method: payments.method,
      note: payments.note,
      number: invoices.number,
      currency: invoices.currency,
      client: clients.name,
    })
    .from(payments)
    .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .where(and(eq(payments.workspaceId, member.workspaceId), between(payments.receivedOn, from, to)))
    .orderBy(asc(payments.receivedOn), asc(payments.createdAt), asc(payments.id));
  return rows.map((row) => ({
    Date: row.receivedOn,
    Type: row.amountCents < 0 ? "Refund" : "Payment",
    "For invoice": row.number,
    Client: row.client,
    Description: row.note,
    // Tax belongs to the invoice, so a payment only has a total.
    Total: plainAmount(row.amountCents),
    Currency: row.currency,
    Method: METHOD[row.method] ?? row.method,
  }));
}

async function costs(tx: Db, member: Member, { from, to }: Period): Promise<Row[]> {
  const rows = await tx
    .select({
      spentOn: expenses.spentOn,
      description: expenses.description,
      amountCents: expenses.amountCents,
      billable: expenses.billable,
      project: projects.name,
      client: clients.name,
      number: invoices.number,
      sentAt: invoices.sentAt,
    })
    .from(expenses)
    .innerJoin(projects, eq(projects.id, expenses.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(billedExpenses, and(eq(billedExpenses.expenseId, expenses.id), sql`${billedExpenses.releasedAt} is null`))
    .leftJoin(invoices, eq(invoices.id, billedExpenses.invoiceId))
    .where(and(eq(expenses.workspaceId, member.workspaceId), between(expenses.spentOn, from, to)))
    .orderBy(asc(expenses.spentOn), asc(expenses.createdAt), asc(expenses.id));
  return rows.map((row) => ({
    Date: row.spentOn,
    Type: "Expense",
    "For invoice": row.number,
    Client: row.client,
    Project: row.project,
    Description: row.description,
    Total: plainAmount(row.amountCents),
    Currency: member.currency,
    Status: row.sentAt ? "Billed" : row.billable ? "Not billed yet" : "Not billed",
  }));
}
