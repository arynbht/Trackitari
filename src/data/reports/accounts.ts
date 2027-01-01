import { and, asc, between, eq, isNotNull, sql } from "drizzle-orm";
import { csvText, joinCsv, plainAmount } from "@/domain/csv";
import { stateOf, type InvoiceState } from "@/domain/invoice-state";
import type { Period } from "@/domain/period";
import type { Tx } from "../db";
import { clients, invoices, invoiceTotals, payments } from "../schema";

/** One column for each thing a program can be told to read. Every row is one invoice or one movement of money. */
const COLUMNS = [
  "Date",
  "Type",
  "Number",
  "For invoice",
  "Client",
  "Description",
  "Due date",
  "Net",
  "Tax",
  "Total",
  "Currency",
  "Status",
] as const;

export type AccountsRow = Partial<Record<(typeof COLUMNS)[number], string>> & { Date: string; Type: string };

/**
 * Invoices by the day on them and payments by the day they arrived, in every currency. A canceled
 * invoice keeps its number and comes to nothing. A draft isn't in it.
 */
export async function accountsRows(tx: Tx, period: Period, today: string): Promise<AccountsRow[]> {
  const rows = [...(await invoicesIn(tx, period, today)), ...(await paymentsIn(tx, period))];
  // Each part is in order already, and a sort keeps the order of rows on the same day.
  return rows.sort((a, b) => a.Date.localeCompare(b.Date));
}

const AMOUNTS: readonly string[] = ["Net", "Tax", "Total"];

/** The amounts come from this file and may start with a minus. Everything else is somebody's words. */
const cell = (column: string, text: string) => (AMOUNTS.includes(column) ? text : csvText(text));

export const accountsCsv = (rows: AccountsRow[]): string =>
  joinCsv([[...COLUMNS], ...rows.map((row) => COLUMNS.map((column) => cell(column, row[column] ?? "")))]);

const STATUS: Record<InvoiceState, string> = {
  draft: "Draft",
  due: "Open",
  late: "Late",
  paid: "Paid",
  canceled: "Canceled",
};

/** As the invoice calls them, whatever they are called now. */
const whoPays = sql<string>`coalesce(nullif(${invoices.toName}, ''), ${clients.name})`;

async function invoicesIn(tx: Tx, { from, to }: Period, today: string): Promise<AccountsRow[]> {
  const rows = await tx
    .select({
      number: invoices.number,
      client: whoPays,
      issueDate: sql<string>`${invoices.issueDate}`,
      dueDate: sql<string>`${invoices.dueDate}`,
      issuedAt: invoices.issuedAt,
      voidedAt: invoices.voidedAt,
      currency: invoices.currency,
      taxCents: invoiceTotals.taxCents,
      totalCents: invoiceTotals.totalCents,
      balanceCents: invoiceTotals.balanceCents,
    })
    .from(invoices)
    .innerJoin(invoiceTotals, eq(invoiceTotals.invoiceId, invoices.id))
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .where(and(isNotNull(invoices.issuedAt), between(invoices.issueDate, from, to)))
    .orderBy(asc(invoices.issueDate), asc(invoices.number));
  return rows.map(({ taxCents, totalCents, ...invoice }) => {
    const state = stateOf(invoice, today);
    const counts = state === "canceled" ? 0 : 1;
    return {
      Date: invoice.issueDate,
      Type: "Invoice",
      Number: String(invoice.number),
      Client: invoice.client,
      "Due date": invoice.dueDate,
      Net: plainAmount(counts * (totalCents - taxCents)),
      Tax: plainAmount(counts * taxCents),
      Total: plainAmount(counts * totalCents),
      Currency: invoice.currency,
      Status: STATUS[state],
    };
  });
}

/** Tax belongs to the invoice, so a payment only has a total. */
async function paymentsIn(tx: Tx, { from, to }: Period): Promise<AccountsRow[]> {
  const rows = await tx
    .select({ payment: payments, number: invoices.number, currency: invoices.currency, client: whoPays })
    .from(payments)
    .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .where(between(payments.receivedOn, from, to))
    .orderBy(asc(payments.receivedOn), asc(payments.createdAt), asc(payments.id));
  return rows.map(({ payment, number, currency, client }) => ({
    Date: payment.receivedOn,
    Type: "Payment",
    "For invoice": String(number),
    Client: client,
    Description: payment.note,
    Total: plainAmount(payment.amountCents),
    Currency: currency,
  }));
}
