import { asc, eq, getViewSelectedFields } from "drizzle-orm";
import { stateOf } from "@/domain/invoice-state";
import { PAID_BY_NAMES } from "@/domain/paid-by";
import { localDate } from "@/domain/time";
import type { ZipFile } from "@/domain/zip";
import type { Tx } from "../db";
import { expenseCsv } from "../expense-csv";
import { listExpenses } from "../expenses";
import type { Me } from "../me";
import {
  clients,
  credits,
  givenBack,
  invoiceLines,
  invoices,
  invoiceTotals,
  payments,
  repeatingBills,
  repeatingLines,
} from "../schema";
import { dayIn, hours, money, percent, sheet, word, yesNo } from "./sheet";

/** Invoices and what became of them, and what was spent. Each invoice is in its own currency. */
export const moneySheets = async (tx: Tx, me: Me, now: Date): Promise<ZipFile[]> => [
  await invoiceSheet(tx, me, now),
  await lineSheet(tx),
  await paymentSheet(tx),
  await creditSheet(tx, me),
  await repeatingSheet(tx, me),
  ["Expenses.csv", expenseCsv(await listExpenses(tx, { from: "0000-01-01", to: "9999-12-31" }), me.currency)],
];

const numberOf = (invoice: { printedNumber: string | null }) => invoice.printedNumber ?? "Draft";

async function invoiceSheet(tx: Tx, { timezone }: Me, now: Date) {
  const day = dayIn(timezone);
  const today = localDate(now, timezone);
  const rows = await tx
    .select({ invoice: invoices, client: clients.name, totals: getViewSelectedFields(invoiceTotals) })
    .from(invoices)
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .innerJoin(invoiceTotals, eq(invoiceTotals.invoiceId, invoices.id))
    .orderBy(asc(invoices.number), asc(invoices.createdAt));
  return sheet(
    "Invoices",
    [
      ["Invoice", ({ invoice }) => numberOf(invoice)],
      ["Client", ({ client }) => client],
      ["State", ({ invoice, totals }) => word(stateOf({ ...invoice, ...totals }, today))],
      ["Date", ({ invoice }) => invoice.issueDate ?? ""],
      ["Due", ({ invoice }) => invoice.dueDate ?? ""],
      ["Currency", ({ invoice }) => invoice.currency],
      ["Subtotal", ({ totals }) => money(totals.subtotalCents)],
      ["Discount", ({ invoice }) => money(invoice.discountCents)],
      ["Tax percent", ({ invoice }) => percent(invoice.taxBasisPoints)],
      ["Tax", ({ totals }) => money(totals.taxCents)],
      ["Total", ({ totals }) => money(totals.totalCents)],
      ["Paid", ({ totals }) => money(totals.paidCents)],
      ["Credited", ({ totals }) => money(totals.creditedCents)],
      ["Still owed", ({ totals }) => money(totals.balanceCents)],
      ["To", ({ invoice }) => invoice.toName],
      ["To address", ({ invoice }) => invoice.toAddress],
      ["Note", ({ invoice }) => invoice.note],
      ["Emailed", ({ invoice }) => day(invoice.emailedAt)],
      ["Canceled", ({ invoice }) => day(invoice.voidedAt)],
    ],
    rows,
  );
}

async function lineSheet(tx: Tx) {
  const rows = await tx
    .select({
      line: invoiceLines,
      printedNumber: invoices.printedNumber,
      currency: invoices.currency,
      client: clients.name,
    })
    .from(invoiceLines)
    .innerJoin(invoices, eq(invoices.id, invoiceLines.invoiceId))
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .orderBy(asc(invoices.number), asc(invoices.createdAt), asc(invoiceLines.position));
  return sheet(
    "Invoice lines",
    [
      ["Invoice", numberOf],
      ["Client", ({ client }) => client],
      ["Under", ({ line }) => line.heading],
      ["Date", ({ line }) => line.workDate ?? ""],
      ["Description", ({ line }) => line.description],
      ["Hours", ({ line }) => hours(line.minutes)],
      ["Rate", ({ line }) => money(line.rateCents)],
      ["Amount", ({ line }) => money(line.amountCents)],
      ["Currency", ({ currency }) => currency],
    ],
    rows,
  );
}

/** Money given back is less than nothing, so the column adds up to what came in. */
async function paymentSheet(tx: Tx) {
  const about = { printedNumber: invoices.printedNumber, currency: invoices.currency, client: clients.name };
  const came = await tx
    .select({ on: payments.receivedOn, moved: payments, ...about })
    .from(payments)
    .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
    .innerJoin(clients, eq(clients.id, invoices.clientId));
  const went = await tx
    .select({ on: givenBack.givenOn, moved: givenBack, ...about })
    .from(givenBack)
    .innerJoin(invoices, eq(invoices.id, givenBack.invoiceId))
    .innerJoin(clients, eq(clients.id, invoices.clientId));
  const rows = [
    ...came.map((row) => ({ ...row, cents: row.moved.amountCents })),
    ...went.map((row) => ({ ...row, cents: -row.moved.amountCents })),
  ].sort((a, b) => a.on.localeCompare(b.on) || a.moved.createdAt.getTime() - b.moved.createdAt.getTime());
  return sheet(
    "Payments",
    [
      ["Date", ({ on }) => on],
      ["Invoice", numberOf],
      ["Client", ({ client }) => client],
      ["Amount", ({ cents }) => money(cents)],
      ["Currency", ({ currency }) => currency],
      ["How", ({ moved }) => PAID_BY_NAMES[moved.method]],
      ["Note", ({ moved }) => moved.note],
    ],
    rows,
  );
}

async function creditSheet(tx: Tx, { timezone }: Me) {
  const rows = await tx
    .select({
      credit: credits,
      printedNumber: invoices.printedNumber,
      currency: invoices.currency,
      client: clients.name,
    })
    .from(credits)
    .innerJoin(invoices, eq(invoices.id, credits.invoiceId))
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .orderBy(asc(credits.number));
  return sheet(
    "Credits",
    [
      ["Credit", ({ credit }) => numberOf(credit)],
      ["Invoice", numberOf],
      ["Client", ({ client }) => client],
      ["Date", ({ credit }) => credit.issueDate],
      ["Before tax", ({ credit }) => money(credit.netCents)],
      ["Tax", ({ credit }) => money(credit.taxCents)],
      ["Total", ({ credit }) => money(credit.netCents + credit.taxCents)],
      ["Currency", ({ currency }) => currency],
      ["Reason", ({ credit }) => credit.reason],
      ["Canceled", ({ credit }) => dayIn(timezone)(credit.voidedAt)],
    ],
    rows,
  );
}

async function repeatingSheet(tx: Tx, { currency, timezone }: Me) {
  const rows = await tx
    .select({ bill: repeatingBills, line: repeatingLines, client: clients.name })
    .from(repeatingBills)
    .innerJoin(clients, eq(clients.id, repeatingBills.clientId))
    .leftJoin(repeatingLines, eq(repeatingLines.billId, repeatingBills.id))
    .orderBy(asc(clients.name), asc(repeatingBills.createdAt), asc(repeatingLines.position));
  return sheet(
    "Repeating bills",
    [
      ["Client", ({ client }) => client],
      ["Every", ({ bill }) => word(bill.every)],
      ["Next", ({ bill }) => bill.nextOn],
      ["Ends", ({ bill }) => bill.endsOn ?? ""],
      ["With hours", ({ bill }) => yesNo(bill.withHours)],
      ["Paused", ({ bill }) => dayIn(timezone)(bill.pausedAt)],
      ["Description", ({ line }) => line?.description ?? ""],
      [`Amount (${currency})`, ({ line }) => money(line?.amountCents ?? null)],
    ],
    rows,
  );
}
