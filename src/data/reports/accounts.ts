import { and, asc, between, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { csvText, joinCsv, plainAmount } from "@/domain/csv";
import { CATEGORIES } from "@/domain/expense";
import { stateOf, type InvoiceState } from "@/domain/invoice-state";
import { PAID_BY_NAMES } from "@/domain/paid-by";
import type { Period } from "@/domain/period";
import type { Tx } from "../db";
import type { Me } from "../me";
import {
  clients,
  credits,
  expenseLines,
  expenses,
  givenBack,
  invoiceLines,
  invoices,
  invoiceTotals,
  payments,
} from "../schema";

/** One column for each thing a program can be told to read. Every row is one piece of paper, one movement of money or one cost. */
const COLUMNS = [
  "Date",
  "Type",
  "Number",
  "For invoice",
  "Client",
  "Description",
  "Category",
  "Paid by",
  "Due date",
  "Net",
  "Tax",
  "Total",
  "Currency",
  "Status",
] as const;

export type AccountsRow = Partial<Record<(typeof COLUMNS)[number], string>> & { Date: string; Type: string };

/**
 * Invoices and credits by the day on them, and payments, money given back and expenses by the day of
 * each. What was sent or paid is in its own currency, and expenses are in the one the person uses. What
 * takes away from an invoice or from what was paid is below zero. A canceled invoice or credit keeps its
 * number and comes to nothing. A draft isn't in it.
 */
export async function accountsRows(tx: Tx, me: Me, period: Period, today: string): Promise<AccountsRow[]> {
  const rows = [
    ...(await invoicesIn(tx, period, today)),
    ...(await creditsIn(tx, period)),
    ...(await paymentsIn(tx, period)),
    ...(await givenBackIn(tx, period)),
    ...(await costsIn(tx, me, period)),
  ];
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
  credited: "Credited",
  canceled: "Canceled",
};

/** As the invoice calls them, whatever they are called now. */
const whoPays = sql<string>`coalesce(nullif(${invoices.toName}, ''), ${clients.name})`;

const invoiceNumber = sql<string>`${invoices.printedNumber}`;

async function invoicesIn(tx: Tx, { from, to }: Period, today: string): Promise<AccountsRow[]> {
  const rows = await tx
    .select({
      number: invoiceNumber,
      client: whoPays,
      issueDate: sql<string>`${invoices.issueDate}`,
      dueDate: sql<string>`${invoices.dueDate}`,
      issuedAt: invoices.issuedAt,
      voidedAt: invoices.voidedAt,
      currency: invoices.currency,
      taxCents: invoiceTotals.taxCents,
      totalCents: invoiceTotals.totalCents,
      creditedCents: invoiceTotals.creditedCents,
      balanceCents: invoiceTotals.balanceCents,
    })
    .from(invoices)
    .innerJoin(invoiceTotals, eq(invoiceTotals.invoiceId, invoices.id))
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .where(and(isNotNull(invoices.issuedAt), between(invoices.issueDate, from, to)))
    .orderBy(asc(invoices.issueDate), asc(invoices.number));
  return rows.map(({ taxCents, totalCents, ...invoice }) => {
    const state = stateOf({ ...invoice, totalCents }, today);
    const counts = state === "canceled" ? 0 : 1;
    return {
      Date: invoice.issueDate,
      Type: "Invoice",
      Number: invoice.number,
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

async function creditsIn(tx: Tx, { from, to }: Period): Promise<AccountsRow[]> {
  const rows = await tx
    .select({
      credit: credits,
      number: sql<string>`${credits.printedNumber}`,
      creditFor: invoiceNumber,
      currency: invoices.currency,
      client: whoPays,
    })
    .from(credits)
    .innerJoin(invoices, eq(invoices.id, credits.invoiceId))
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .where(between(credits.issueDate, from, to))
    .orderBy(asc(credits.issueDate), asc(credits.number));
  return rows.map(({ credit, number, creditFor, currency, client }) => {
    const takesOff = credit.voidedAt ? 0 : -1;
    return {
      Date: credit.issueDate,
      Type: "Credit",
      Number: number,
      "For invoice": creditFor,
      Client: client,
      Description: credit.reason,
      Net: plainAmount(takesOff * credit.netCents),
      Tax: plainAmount(takesOff * credit.taxCents),
      Total: plainAmount(takesOff * (credit.netCents + credit.taxCents)),
      Currency: currency,
      Status: credit.voidedAt ? "Canceled" : "",
    };
  });
}

/** Tax belongs to the invoice, so a payment only has a total. */
async function paymentsIn(tx: Tx, { from, to }: Period): Promise<AccountsRow[]> {
  const rows = await tx
    .select({ payment: payments, number: invoiceNumber, currency: invoices.currency, client: whoPays })
    .from(payments)
    .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .where(between(payments.receivedOn, from, to))
    .orderBy(asc(payments.receivedOn), asc(payments.createdAt), asc(payments.id));
  return rows.map(({ payment, number, currency, client }) => ({
    Date: payment.receivedOn,
    Type: "Payment",
    "For invoice": number,
    Client: client,
    Description: payment.note,
    "Paid by": PAID_BY_NAMES[payment.method],
    Total: plainAmount(payment.amountCents),
    Currency: currency,
  }));
}

async function givenBackIn(tx: Tx, { from, to }: Period): Promise<AccountsRow[]> {
  const rows = await tx
    .select({ given: givenBack, number: invoiceNumber, currency: invoices.currency, client: whoPays })
    .from(givenBack)
    .innerJoin(invoices, eq(invoices.id, givenBack.invoiceId))
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .where(between(givenBack.givenOn, from, to))
    .orderBy(asc(givenBack.givenOn), asc(givenBack.createdAt), asc(givenBack.id));
  return rows.map(({ given, number, currency, client }) => ({
    Date: given.givenOn,
    Type: "Money given back",
    "For invoice": number,
    Client: client,
    Description: given.note,
    "Paid by": PAID_BY_NAMES[given.method],
    Total: plainAmount(-given.amountCents),
    Currency: currency,
  }));
}

/** What was spent and what drives come to, as it cost the person. What a client pays back is on its invoice. */
async function costsIn(tx: Tx, me: Me, { from, to }: Period): Promise<AccountsRow[]> {
  const onInvoice = tx
    .select({ expenseId: invoiceLines.expenseId, number: invoiceNumber.as("number") })
    .from(invoiceLines)
    .innerJoin(invoices, eq(invoices.id, invoiceLines.invoiceId))
    .where(and(isNotNull(invoices.issuedAt), isNull(invoices.voidedAt)))
    .as("on_invoice");
  const rows = await tx
    .select({
      expense: expenses,
      description: expenseLines.description,
      client: clients.name,
      number: onInvoice.number,
    })
    .from(expenses)
    .innerJoin(expenseLines, eq(expenseLines.expenseId, expenses.id))
    .leftJoin(clients, eq(clients.id, expenses.clientId))
    .leftJoin(onInvoice, eq(onInvoice.expenseId, expenses.id))
    .where(between(expenses.spentOn, from, to))
    .orderBy(asc(expenses.spentOn), asc(expenses.createdAt), asc(expenses.id));
  return rows.map(({ expense, description, client, number }) => ({
    Date: expense.spentOn,
    Type: expense.distanceTenths === null ? "Expense" : "Drive",
    "For invoice": number ?? "",
    Client: client ?? "",
    Description: description,
    Category: CATEGORIES[expense.category],
    Total: plainAmount(expense.amountCents),
    Currency: me.currency,
  }));
}
