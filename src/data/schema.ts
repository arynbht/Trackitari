import { sql } from "drizzle-orm";
import { customType, integer, sqliteTable, sqliteView, text } from "drizzle-orm/sqlite-core";
import { toHex } from "@/domain/bytes";
import type { Category } from "@/domain/expense";
import { PAID_BY } from "@/domain/paid-by";
import { REMINDERS } from "@/domain/reminder";
import { EVERY } from "@/domain/repeat";
import { newId } from "./id";

/** The tables in `migrations`, as the queries see them. A test fails when the two differ. */

const moment = customType<{ data: Date; driverData: string }>({
  dataType: () => "text",
  toDriver: (at) => at.toISOString(),
  fromDriver: (kept) => new Date(kept),
});
const flag = (name: string) => integer(name, { mode: "boolean" });
const id = () => text().primaryKey().notNull().$defaultFn(newId);
const createdAt = () =>
  moment("created_at")
    .notNull()
    .$defaultFn(() => new Date());

const SEEN = ["commits", "claude_code", "calendar"] as const;

export const business = sqliteTable("business", {
  id: integer().primaryKey(),
  name: text().notNull().default(""),
  person: text().notNull().default(""),
  email: text().notNull().default(""),
  address: text().notNull().default(""),
  currency: text().notNull().default("USD"),
  timezone: text().notNull().default("UTC"),
  rateCents: integer("rate_cents"),
  paymentTermsDays: integer("payment_terms_days").notNull().default(30),
  roundMinutes: integer("round_minutes"),
  guideHidden: flag("guide_hidden").notNull().default(false),
  nextInvoice: integer("next_invoice").notNull().default(1001),
  started: flag("started").notNull().default(false),
  claudeCode: flag("claude_code").notNull().default(false),
  secondFolder: text("second_folder").notNull().default(""),
  distanceUnit: text("distance_unit", { enum: ["mi", "km"] })
    .notNull()
    .default("mi"),
  distanceRate: integer("distance_rate"),
  invoicePrefix: text("invoice_prefix").notNull().default(""),
  invoiceDigits: integer("invoice_digits").notNull().default(0),
  remindInvoices: flag("remind_invoices").notNull().default(true),
  remindMonthEnd: flag("remind_month_end").notNull().default(true),
  remindNoTime: flag("remind_no_time").notNull().default(true),
  /** The days of the week worked, Monday as 1: "12345". */
  workDays: text("work_days").notNull().default("12345"),
  dayOff: text("day_off"),
});

/** How a client pays by bank transfer. What the codes are called depends on the country. */
export const bank = sqliteTable("bank", {
  id: integer().primaryKey(),
  country: text().notNull().default(""),
  accountName: text("account_name").notNull().default(""),
  bankName: text("bank_name").notNull().default(""),
  bankCode: text("bank_code").notNull().default(""),
  accountNumber: text("account_number").notNull().default(""),
  accountType: text("account_type").notNull().default(""),
  extra: text().notNull().default(""),
});

export const clients = sqliteTable("clients", {
  id: id(),
  name: text().notNull(),
  email: text().notNull().default(""),
  address: text().notNull().default(""),
  color: text().notNull().default("sun"),
  rateCents: integer("rate_cents"),
  paymentTermsDays: integer("payment_terms_days"),
  roundMinutes: integer("round_minutes"),
  noteRequired: flag("note_required").notNull().default(false),
  archivedAt: moment("archived_at"),
  createdAt: createdAt(),
});

export const projects = sqliteTable("projects", {
  id: id(),
  clientId: text("client_id").notNull(),
  name: text().notNull(),
  code: text().notNull().default(""),
  rateCents: integer("rate_cents"),
  billable: flag("billable").notNull().default(true),
  startsOn: text("starts_on"),
  budgetMinutes: integer("budget_minutes"),
  budgetCents: integer("budget_cents"),
  budgetEvery: text("budget_every", { enum: ["once", "month"] })
    .notNull()
    .default("once"),
  fixedCents: integer("fixed_cents"),
  archivedAt: moment("archived_at"),
  createdAt: createdAt(),
});

export const tasks = sqliteTable("tasks", {
  id: id(),
  projectId: text("project_id").notNull(),
  name: text().notNull(),
  estimateMinutes: integer("estimate_minutes"),
  position: integer().notNull().default(0),
  doneAt: moment("done_at"),
  createdAt: createdAt(),
});

export const timeEntries = sqliteTable("time_entries", {
  id: id(),
  projectId: text("project_id").notNull(),
  taskId: text("task_id"),
  workDate: text("work_date").notNull(),
  startedAt: moment("started_at"),
  endedAt: moment("ended_at"),
  minutes: integer(),
  /** The database works out this one, the rate and `covered`, so nothing here sets them. */
  chargeMinutes: integer("charge_minutes"),
  rateCents: integer("rate_cents").notNull().default(0),
  billable: flag("billable").notNull().default(true),
  covered: flag("covered").notNull().default(false),
  note: text().notNull().default(""),
  source: text({ enum: ["timer", "typed", "import", ...SEEN] })
    .notNull()
    .default("typed"),
  sourceLabel: text("source_label").notNull().default(""),
  createdAt: createdAt(),
});

export const activity = sqliteTable("activity", {
  id: id(),
  projectId: text("project_id"),
  source: text({ enum: SEEN }).notNull(),
  externalId: text("external_id").notNull(),
  happenedAt: moment("happened_at").notNull(),
  endedAt: moment("ended_at"),
  title: text().notNull(),
  folderId: text("folder_id"),
  calendarId: text("calendar_id"),
});

export const suggestions = sqliteTable("suggestions", {
  id: id(),
  projectId: text("project_id"),
  workDate: text("work_date").notNull(),
  startedAt: moment("started_at").notNull(),
  endedAt: moment("ended_at").notNull(),
  note: text().notNull().default(""),
  source: text({ enum: SEEN }).notNull(),
  sourceLabel: text("source_label").notNull().default(""),
  decision: text({ enum: ["accepted", "dismissed"] }),
  decidedAt: moment("decided_at"),
  entryId: text("entry_id"),
  createdAt: createdAt(),
});

export const contacts = sqliteTable("contacts", {
  id: id(),
  clientId: text("client_id").notNull(),
  name: text().notNull(),
  role: text().notNull().default(""),
  email: text().notNull().default(""),
  phone: text().notNull().default(""),
  createdAt: createdAt(),
});

export const notes = sqliteTable("notes", {
  id: id(),
  clientId: text("client_id").notNull(),
  projectId: text("project_id"),
  body: text().notNull(),
  createdAt: createdAt(),
});

export const savedViews = sqliteTable("saved_views", {
  id: id(),
  name: text().notNull(),
  query: text().notNull(),
  createdAt: createdAt(),
});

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
  billId: text("bill_id").notNull(),
  dueOn: text("due_on").notNull(),
  invoiceId: text("invoice_id"),
  createdAt: createdAt(),
});

export const reminders = sqliteTable("reminders", {
  id: id(),
  invoiceId: text("invoice_id").notNull(),
  kind: text({ enum: REMINDERS }).notNull(),
  writtenAt: moment("written_at").notNull(),
});

/** A project folder on this computer. */
export const folders = sqliteTable("folders", {
  id: id(),
  path: text().notNull(),
  name: text().notNull(),
  projectId: text("project_id"),
  notForAClient: flag("not_for_a_client").notNull().default(false),
  readAt: moment("read_at"),
  problem: text().notNull().default(""),
  createdAt: createdAt(),
});

/** The address is a secret: never show it whole, log it, or put it in an error. */
export const calendars = sqliteTable("calendars", {
  id: id(),
  name: text().notNull(),
  address: text().notNull(),
  readAt: moment("read_at"),
  problem: text().notNull().default(""),
  createdAt: createdAt(),
});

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
