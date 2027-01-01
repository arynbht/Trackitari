import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { REMINDERS } from "@/domain/reminder";
import { createdAt, flag, id, moment } from "./columns";

export * from "./schema-money";

/** The tables in `migrations`, as the queries see them. A test fails when the two differ. */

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
  nextEstimate: integer("next_estimate").notNull().default(101),
  /** Why Claude Code couldn't be read the last time. Empty when it could. */
  claudeCodeProblem: text("claude_code_problem").notNull().default(""),
  /** What they want to work, and to earn, in a week. Null for no target. */
  targetMinutes: integer("target_minutes"),
  targetCents: integer("target_cents"),
});

/** The working days they said they were off. `business.dayOff` only has the last, and adds itself here. */
export const daysOff = sqliteTable("days_off", { day: text().primaryKey().notNull() });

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
  importId: text("import_id"),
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
  importId: text("import_id"),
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
  importId: text("import_id"),
  /** The row of a file it came from, as that was written. */
  importRow: text("import_row"),
  /** Billed before it came here, so it is on no invoice. Ask `isBilled`, which counts both. */
  billedElsewhere: flag("billed_elsewhere").notNull().default(false),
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

/** A file of old hours, or of clients, brought in from elsewhere. */
export const imports = sqliteTable("imports", {
  id: id(),
  kind: text({ enum: ["hours", "clients"] }).notNull(),
  fileName: text("file_name").notNull(),
  rowCount: integer("row_count").notNull(),
  createdAt: createdAt(),
  undoneAt: moment("undone_at"),
});
