import { sql } from "drizzle-orm";
import { customType, integer, sqliteTable, sqliteView, text } from "drizzle-orm/sqlite-core";
import { toHex } from "@/domain/bytes";
import type { Category } from "@/domain/expense";
import { PAID_BY } from "@/domain/paid-by";
import { EVERY } from "@/domain/repeat";
import { createdAt, flag, id, moment } from "./columns";

/** The tables about money: invoices, credits, repeating bills, expenses, files and estimates. */

/** A draft until `issuedAt`. From then on nothing printed on it changes. */
export const invoices = sqliteTable("invoices", {
  id: id(),
  clientId: text("client_id").notNull(),
  number: integer(),
  /** The number as it is on paper. The database writes it when the invoice gets its number. */
  printedNumber: text("printed_number"),
  currency: text().notNull(),
  termsDays: integer("terms_days").notNull(),
  issueDate: text("issue_date"),
  dueDate: text("due_date"),
  discountCents: integer("discount_cents").notNull().default(0),
  taxBasisPoints: integer("tax_basis_points").notNull().default(0),
  note: text().notNull().default(""),
  fromName: text("from_name").notNull().default(""),
  fromAddress: text("from_address").notNull().default(""),
  toName: text("to_name").notNull().default(""),
  toAddress: text("to_address").notNull().default(""),
  payTo: text("pay_to", { mode: "json" }).$type<[name: string, value: string][]>().notNull().default([]),
  payNote: text("pay_note").notNull().default(""),
  issuedAt: moment("issued_at"),
  emailedAt: moment("emailed_at"),
  voidedAt: moment("voided_at"),
  createdAt: createdAt(),
});

export const invoiceLines = sqliteTable("invoice_lines", {
  id: id(),
  invoiceId: text("invoice_id").notNull(),
  position: integer().notNull(),
  heading: text().notNull().default(""),
  workDate: text("work_date"),
  description: text().notNull().default(""),
  minutes: integer(),
  rateCents: integer("rate_cents"),
  amountCents: integer("amount_cents").notNull(),
  timeEntryId: text("time_entry_id"),
  priceOf: text("price_of"),
  expenseId: text("expense_id"),
  repeatingRunId: text("repeating_run_id"),
  /** The fixed amount of an estimate that it bills, beside the hours of its project. */
  estimateLineId: text("estimate_line_id"),
});

export const payments = sqliteTable("payments", {
  id: id(),
  invoiceId: text("invoice_id").notNull(),
  amountCents: integer("amount_cents").notNull(),
  receivedOn: text("received_on").notNull(),
  method: text({ enum: PAID_BY }).notNull().default("bank"),
  note: text().notNull().default(""),
  createdAt: createdAt(),
});

/** Takes money off an invoice that was sent. Final at once, with a number of its own. */
export const credits = sqliteTable("credits", {
  id: id(),
  invoiceId: text("invoice_id").notNull(),
  number: integer().notNull(),
  /** The database writes it, as it does an invoice's. */
  printedNumber: text("printed_number"),
  issueDate: text("issue_date").notNull(),
  netCents: integer("net_cents").notNull(),
  taxCents: integer("tax_cents").notNull(),
  reason: text().notNull(),
  emailedAt: moment("emailed_at"),
  voidedAt: moment("voided_at"),
  createdAt: createdAt(),
});

/** Money sent back to a client who had paid more than they owe. */
export const givenBack = sqliteTable("given_back", {
  id: id(),
  invoiceId: text("invoice_id").notNull(),
  amountCents: integer("amount_cents").notNull(),
  givenOn: text("given_on").notNull(),
  method: text({ enum: PAID_BY }).notNull().default("bank"),
  note: text().notNull().default(""),
  createdAt: createdAt(),
});

/** What each invoice adds up to. The database works it out. */
export const invoiceTotals = sqliteView("invoice_totals", {
  invoiceId: text("invoice_id").notNull(),
  subtotalCents: integer("subtotal_cents").notNull(),
  taxCents: integer("tax_cents").notNull(),
  totalCents: integer("total_cents").notNull(),
  /** What came in, less what was given back. */
  paidCents: integer("paid_cents").notNull(),
  /** Below zero when the client is owed money back. */
  balanceCents: integer("balance_cents").notNull(),
  creditedCents: integer("credited_cents").notNull(),
  givenBackCents: integer("given_back_cents").notNull(),
}).existing();

/** Every number an invoice or a credit has. They share one run. */
export const numbersUsed = sqliteView("numbers_used", {
  id: text().notNull(),
  number: integer().notNull(),
  printedNumber: text("printed_number").notNull(),
}).existing();

export const repeatingBills = sqliteTable("repeating_bills", {
  id: id(),
  clientId: text("client_id").notNull(),
  every: text({ enum: EVERY }).notNull(),
  nextOn: text("next_on").notNull(),
  endsOn: text("ends_on"),
  withHours: flag("with_hours").notNull().default(false),
  pausedAt: moment("paused_at"),
  createdAt: createdAt(),
});

export const repeatingLines = sqliteTable("repeating_lines", {
  id: id(),
  billId: text("bill_id").notNull(),
  position: integer().notNull(),
  description: text().notNull(),
  amountCents: integer("amount_cents").notNull(),
});

/** Every time a repeating bill came due, and the draft it went on. */
export const repeatingRuns = sqliteTable("repeating_runs", {
  id: id(),
  /** Null once the bill was ended. */
  billId: text("bill_id"),
  dueOn: text("due_on").notNull(),
  invoiceId: text("invoice_id"),
  createdAt: createdAt(),
});

/** The lines of repeating bills that a canceled invoice let go of. */
export const repeatsToBill = sqliteView("repeats_to_bill", {
  runId: text("run_id").notNull(),
  dueOn: text("due_on").notNull(),
  clientId: text("client_id").notNull(),
  position: integer().notNull(),
  description: text().notNull(),
  amountCents: integer("amount_cents").notNull(),
}).existing();

/** What the person spent, or drove. `expense_lines` has what it says and charges on an invoice. */
export const expenses = sqliteTable("expenses", {
  id: id(),
  clientId: text("client_id"),
  projectId: text("project_id"),
  spentOn: text("spent_on").notNull(),
  description: text().notNull(),
  category: text().$type<Category>().notNull(),
  amountCents: integer("amount_cents").notNull().default(0),
  distanceTenths: integer("distance_tenths"),
  /** The database works out these two, and what a drive comes to, so nothing here sets them. */
  distanceUnit: text("distance_unit", { enum: ["mi", "km"] }),
  distanceRate: integer("distance_rate"),
  billable: flag("billable").notNull().default(false),
  markupBasisPoints: integer("markup_basis_points").notNull().default(0),
  createdAt: createdAt(),
});

export const expenseLines = sqliteView("expense_lines", {
  expenseId: text("expense_id").notNull(),
  heading: text().notNull(),
  description: text().notNull(),
  chargeCents: integer("charge_cents").notNull(),
}).existing();

/** The bytes go in with `unhex` and come out with `hex`, because only text and numbers pass to the data file. */
const bytes = customType<{ data: Uint8Array; driverData: string }>({
  dataType: () => "blob",
  toDriver: (content) => sql`unhex(${toHex(content)})`,
});

export const files = sqliteTable("files", {
  id: id(),
  clientId: text("client_id"),
  projectId: text("project_id"),
  expenseId: text("expense_id"),
  name: text().notNull(),
  content: bytes("content").notNull(),
  createdAt: createdAt(),
});

/** A draft until `issuedAt`. From then on only what became of it changes. */
export const estimates = sqliteTable("estimates", {
  id: id(),
  clientId: text("client_id").notNull(),
  number: integer(),
  title: text().notNull(),
  currency: text().notNull(),
  validUntil: text("valid_until"),
  taxBasisPoints: integer("tax_basis_points").notNull().default(0),
  note: text().notNull().default(""),
  issueDate: text("issue_date"),
  fromName: text("from_name").notNull().default(""),
  fromAddress: text("from_address").notNull().default(""),
  toName: text("to_name").notNull().default(""),
  toAddress: text("to_address").notNull().default(""),
  issuedAt: moment("issued_at"),
  emailedAt: moment("emailed_at"),
  answer: text({ enum: ["accepted", "declined"] }),
  answeredAt: moment("answered_at"),
  projectId: text("project_id"),
  depositLineId: text("deposit_line_id"),
  depositOffLineId: text("deposit_off_line_id"),
  versionOf: text("version_of"),
  createdAt: createdAt(),
});

export const estimateLines = sqliteTable("estimate_lines", {
  id: id(),
  estimateId: text("estimate_id").notNull(),
  position: integer().notNull(),
  description: text().notNull(),
  /** The client may take it or leave it. */
  optional: flag("optional").notNull().default(false),
  /** The low end when there is a high one. */
  minutes: integer(),
  toMinutes: integer("to_minutes"),
  rateCents: integer("rate_cents"),
  amountCents: integer("amount_cents").notNull(),
  toAmountCents: integer("to_amount_cents"),
});

/** What the client said yes to: a row for every line but the choices they left. */
export const estimateAgreed = sqliteTable("estimate_agreed", {
  lineId: text("line_id").primaryKey().notNull(),
  minutes: integer(),
  amountCents: integer("amount_cents").notNull(),
  byHand: flag("by_hand").notNull().default(false),
});

/** What each estimate adds up to, in all but the optional lines. `net` is before tax, and `to` is the high end. */
export const estimateTotals = sqliteView("estimate_totals", {
  estimateId: text("estimate_id").notNull(),
  minutes: integer().notNull(),
  toMinutes: integer("to_minutes").notNull(),
  netCents: integer("net_cents").notNull(),
  netToCents: integer("net_to_cents").notNull(),
  taxCents: integer("tax_cents").notNull(),
  taxToCents: integer("tax_to_cents").notNull(),
  totalCents: integer("total_cents").notNull(),
  totalToCents: integer("total_to_cents").notNull(),
  /** These are null until there is a yes. */
  agreedMinutes: integer("agreed_minutes"),
  agreedNetCents: integer("agreed_net_cents"),
  agreedTaxCents: integer("agreed_tax_cents"),
  agreedTotalCents: integer("agreed_total_cents"),
}).existing();

/** The fixed amounts agreed beside hours that are on no invoice with a number. */
export const agreedToBill = sqliteView("agreed_to_bill", {
  lineId: text("line_id").notNull(),
  projectId: text("project_id").notNull(),
  clientId: text("client_id").notNull(),
  projectName: text("project_name").notNull(),
  answeredAt: moment("answered_at").notNull(),
  position: integer().notNull(),
  description: text().notNull(),
  amountCents: integer("amount_cents").notNull(),
}).existing();
