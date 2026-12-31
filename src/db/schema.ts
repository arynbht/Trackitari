// The tables as TypeScript sees them. The rules (keys, checks, locks, who may see what) live in
// supabase/migrations, and schema.test.ts fails when the two disagree.
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  customType,
  date,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  pgView,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const entrySource = pgEnum("entry_source", ["timer", "typed", "github", "claude_code", "calendar", "import"]);
export const invoiceKind = pgEnum("invoice_kind", ["invoice", "credit"]);
export const memberRole = pgEnum("member_role", ["owner", "manager", "member"]);
export const paymentMethod = pgEnum("payment_method", ["card", "bank", "check", "cash", "other"]);
export const suggestionDecision = pgEnum("suggestion_decision", ["accepted", "dismissed"]);

export const invites = pgTable("invites", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  email: text().notNull(),
  role: memberRole().default("member").notNull(),
  tokenHash: text("token_hash").notNull(),
  invitedBy: uuid("invited_by").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const clients = pgTable("clients", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  name: text().notNull(),
  email: text().default("").notNull(),
  address: text().default("").notNull(),
  color: text().default("sun").notNull(),
  rateCents: bigint("rate_cents", { mode: "number" }),
  paymentTermsDays: integer("payment_terms_days"),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  roundMinutes: integer("round_minutes"),
  noteRequired: boolean("note_required").default(false).notNull(),
});

export const projects = pgTable("projects", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  clientId: uuid("client_id").notNull(),
  name: text().notNull(),
  rateCents: bigint("rate_cents", { mode: "number" }),
  budgetMinutes: integer("budget_minutes"),
  billable: boolean().default(true).notNull(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  code: text().default("").notNull(),
  startsOn: date("starts_on"),
  budgetCents: bigint("budget_cents", { mode: "number" }),
  budgetEvery: text("budget_every", { enum: ["once", "month"] })
    .default("once")
    .notNull(),
  fixedCents: bigint("fixed_cents", { mode: "number" }),
});

export const imports = pgTable("imports", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  createdBy: uuid("created_by").notNull(),
  fileName: text("file_name").notNull(),
  rowCount: integer("row_count").notNull(),
  undoneAt: timestamp("undone_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const timeEntries = pgTable("time_entries", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  userId: uuid("user_id").notNull(),
  projectId: uuid("project_id").notNull(),
  workDate: date("work_date").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  minutes: integer(),
  rateCents: bigint("rate_cents", { mode: "number" }).default(0).notNull(),
  billable: boolean().default(true).notNull(),
  note: text().default("").notNull(),
  source: entrySource().default("typed").notNull(),
  sourceLabel: text("source_label").default("").notNull(),
  importId: uuid("import_id"),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  approvedBy: uuid("approved_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  taskId: uuid("task_id"),
  /** What the client is charged for. The database works it out, so nothing here sets it. */
  chargeMinutes: integer("charge_minutes"),
  /** Not billable only because a fixed price covers it. The database sets it for new time. */
  covered: boolean().default(false).notNull(),
});

export const repos = pgTable("repos", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  projectId: uuid("project_id").notNull(),
  fullName: text("full_name").notNull(),
  installationId: bigint("installation_id", { mode: "number" }),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const activityEvents = pgTable("activity_events", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  userId: uuid("user_id").notNull(),
  projectId: uuid("project_id"),
  source: entrySource().notNull(),
  externalId: text("external_id").notNull(),
  happenedAt: timestamp("happened_at", { withTimezone: true }).notNull(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  title: text().notNull(),
  url: text().default("").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const suggestions = pgTable("suggestions", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  userId: uuid("user_id").notNull(),
  projectId: uuid("project_id"),
  workDate: date("work_date").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  endedAt: timestamp("ended_at", { withTimezone: true }).notNull(),
  note: text().default("").notNull(),
  source: entrySource().notNull(),
  sourceLabel: text("source_label").default("").notNull(),
  noteWritten: boolean("note_written").default(false).notNull(),
  guessed: boolean().default(true).notNull(),
  decision: suggestionDecision(),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  entryId: uuid("entry_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const expenses = pgTable("expenses", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  userId: uuid("user_id").notNull(),
  projectId: uuid("project_id").notNull(),
  spentOn: date("spent_on").notNull(),
  description: text().notNull(),
  amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
  billable: boolean().default(true).notNull(),
  receiptPath: text("receipt_path"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  receiptId: uuid("receipt_id"),
  milesTenths: integer("miles_tenths"),
  mileRateTenths: integer("mile_rate_tenths"),
});

export const billedTime = pgTable("billed_time", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  invoiceId: uuid("invoice_id").notNull(),
  timeEntryId: uuid("time_entry_id").notNull(),
  lineId: uuid("line_id"),
  releasedAt: timestamp("released_at", { withTimezone: true }),
});

export const billedExpenses = pgTable("billed_expenses", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  invoiceId: uuid("invoice_id").notNull(),
  expenseId: uuid("expense_id").notNull(),
  lineId: uuid("line_id"),
  releasedAt: timestamp("released_at", { withTimezone: true }),
});

export const recurringInvoices = pgTable("recurring_invoices", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  clientId: uuid("client_id").notNull(),
  description: text().notNull(),
  amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
  /** Null when it repeats every week. */
  dayOfMonth: integer("day_of_month"),
  every: text({ enum: ["week", "month", "quarter", "year"] })
    .default("month")
    .notNull(),
  nextOn: date("next_on").notNull(),
  pausedAt: timestamp("paused_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const mailCounts = pgTable(
  "mail_counts",
  {
    workspaceId: uuid("workspace_id").notNull(),
    day: date().notNull(),
    sent: integer().default(0).notNull(),
    notes: integer().default(0).notNull(),
  },
  (table) => [primaryKey({ columns: [table.workspaceId, table.day] })],
);

export const reminders = pgTable("reminders", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  invoiceId: uuid("invoice_id").notNull(),
  daysLate: integer("days_late").notNull(),
  sentTo: text("sent_to").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }).defaultNow().notNull(),
});

export const clientLinks = pgTable("client_links", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  clientId: uuid("client_id").notNull(),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  lastOpenedAt: timestamp("last_opened_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const automations = pgTable("automations", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  name: text().notNull(),
  trigger: text().notNull(),
  conditions: jsonb().default([]).notNull(),
  action: text().notNull(),
  settings: jsonb().default({}).notNull(),
  dailyLimit: integer("daily_limit").default(20).notNull(),
  enabled: boolean().default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  removedAt: timestamp("removed_at", { withTimezone: true }),
});

export const calendarFeeds = pgTable(
  "calendar_feeds",
  {
    workspaceId: uuid("workspace_id").notNull(),
    userId: uuid("user_id").notNull(),
    url: text().notNull(),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    triedAt: timestamp("tried_at", { withTimezone: true }),
    problem: text().default("").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.workspaceId, table.userId] })],
);

export const deviceTokens = pgTable("device_tokens", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  userId: uuid("user_id").notNull(),
  name: text().notNull(),
  tokenHash: text("token_hash").notNull(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const auditLog = pgTable("audit_log", {
  id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({
    name: "audit_log_id_seq",
    startWith: 1,
    increment: 1,
    minValue: 1,
    maxValue: 9223372036854775807,
    cache: 1,
  }),
  workspaceId: uuid("workspace_id").notNull(),
  actorId: uuid("actor_id"),
  tableName: text("table_name").notNull(),
  rowId: uuid("row_id").notNull(),
  action: text().notNull(),
  before: jsonb(),
  after: jsonb(),
  at: timestamp({ withTimezone: true }).defaultNow().notNull(),
});

export const workspaces = pgTable("workspaces", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  name: text().notNull(),
  currency: char({ length: 3 }).default("USD").notNull(),
  timezone: text().default("UTC").notNull(),
  defaultRateCents: bigint("default_rate_cents", { mode: "number" }),
  paymentTermsDays: integer("payment_terms_days").default(30).notNull(),
  invoicePrefix: text("invoice_prefix").default("INV-").notNull(),
  nextInvoiceNumber: integer("next_invoice_number").default(1).notNull(),
  address: text().default("").notNull(),
  invoiceFooter: text("invoice_footer").default("").notNull(),
  createdBy: uuid("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  roundMinutes: integer("round_minutes"),
  mileRateTenths: integer("mile_rate_tenths"),
  claudeNotes: boolean("claude_notes").default(false).notNull(),
});

export const profiles = pgTable("profiles", {
  id: uuid().primaryKey().notNull(),
  email: text().notNull(),
  name: text().default("").notNull(),
  timezone: text().default("UTC").notNull(),
  githubLogin: text("github_login").default("").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const automationRuns = pgTable("automation_runs", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  automationId: uuid("automation_id").notNull(),
  subjectKey: text("subject_key").notNull(),
  trial: boolean().default(false).notNull(),
  outcome: text().notNull(),
  detail: text().default("").notNull(),
  ranAt: timestamp("ran_at", { withTimezone: true }).defaultNow().notNull(),
});

export const invoices = pgTable("invoices", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  clientId: uuid("client_id").notNull(),
  kind: invoiceKind().default("invoice").notNull(),
  creditsInvoiceId: uuid("credits_invoice_id"),
  number: text(),
  currency: char({ length: 3 }).default("USD").notNull(),
  issueDate: date("issue_date")
    .default(sql`private.today()`)
    .notNull(),
  dueDate: date("due_date").notNull(),
  periodStart: date("period_start"),
  periodEnd: date("period_end"),
  discountCents: bigint("discount_cents", { mode: "number" }).default(0).notNull(),
  taxBasisPoints: integer("tax_basis_points").default(0).notNull(),
  /** The tax a credit gives back, which can be a cent off its rate so that several add up to the invoice's. */
  creditTaxCents: bigint("credit_tax_cents", { mode: "number" }),
  note: text().default("").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  voidedAt: timestamp("voided_at", { withTimezone: true }),
  voidReason: text("void_reason").default("").notNull(),
  createdBy: uuid("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const invoiceLines = pgTable("invoice_lines", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  invoiceId: uuid("invoice_id").notNull(),
  position: integer().notNull(),
  heading: text().default("").notNull(),
  workDate: date("work_date"),
  description: text().notNull(),
  minutes: integer(),
  rateCents: bigint("rate_cents", { mode: "number" }),
  amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
});

export const payments = pgTable("payments", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  invoiceId: uuid("invoice_id").notNull(),
  amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
  method: paymentMethod().notNull(),
  receivedOn: date("received_on").notNull(),
  externalId: text("external_id"),
  note: text().default("").notNull(),
  recordedBy: uuid("recorded_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const estimates = pgTable("estimates", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  clientId: uuid("client_id").notNull(),
  title: text().notNull(),
  validUntil: date("valid_until"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  declinedAt: timestamp("declined_at", { withTimezone: true }),
  projectId: uuid("project_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const estimateLines = pgTable("estimate_lines", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  estimateId: uuid("estimate_id").notNull(),
  position: integer().notNull(),
  description: text().notNull(),
  minutes: integer(),
  rateCents: bigint("rate_cents", { mode: "number" }),
  amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
});

export const projectRates = pgTable("project_rates", {
  projectId: uuid("project_id").notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  userId: uuid("user_id").notNull(),
  rateCents: bigint("rate_cents", { mode: "number" }).notNull(),
});

export const memberships = pgTable("memberships", {
  workspaceId: uuid("workspace_id").notNull(),
  userId: uuid("user_id").notNull(),
  role: memberRole().default("member").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const timesheets = pgTable("timesheets", {
  workspaceId: uuid("workspace_id").notNull(),
  userId: uuid("user_id").notNull(),
  weekStart: date("week_start").notNull(),
  submittedAt: timestamp("submitted_at", { withTimezone: true }).defaultNow().notNull(),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  approvedBy: uuid("approved_by"),
  returnedNote: text("returned_note").default("").notNull(),
});

export const tasks = pgTable("tasks", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  projectId: uuid("project_id").notNull(),
  name: text().notNull(),
  estimateMinutes: integer("estimate_minutes"),
  assignedTo: uuid("assigned_to"),
  position: integer().default(0).notNull(),
  doneAt: timestamp("done_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const contacts = pgTable("contacts", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  clientId: uuid("client_id").notNull(),
  name: text().notNull(),
  role: text().default("").notNull(),
  email: text().default("").notNull(),
  phone: text().default("").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const notes = pgTable("notes", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  clientId: uuid("client_id").notNull(),
  /** Null when the note is about the client as a whole. */
  projectId: uuid("project_id"),
  writtenBy: uuid("written_by"),
  body: text().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

const bytes = customType<{ data: Uint8Array }>({ dataType: () => "bytea" });

export const files = pgTable("files", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  /** Null for a receipt. */
  clientId: uuid("client_id"),
  projectId: uuid("project_id"),
  uploadedBy: uuid("uploaded_by"),
  name: text().notNull(),
  contentType: text("content_type").default("application/octet-stream").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  content: bytes().notNull(),
  externalId: text("external_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const receiptInboxes = pgTable("receipt_inboxes", {
  workspaceId: uuid("workspace_id").notNull(),
  userId: uuid("user_id").notNull(),
  token: text().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const billedPrices = pgTable("billed_prices", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  invoiceId: uuid("invoice_id").notNull(),
  projectId: uuid("project_id").notNull(),
  lineId: uuid("line_id"),
  releasedAt: timestamp("released_at", { withTimezone: true }),
});

export const personTerms = pgTable("person_terms", {
  workspaceId: uuid("workspace_id").notNull(),
  userId: uuid("user_id").notNull(),
  contractor: boolean().default(false).notNull(),
  payCents: bigint("pay_cents", { mode: "number" }),
  weekMinutes: integer("week_minutes").default(2400).notNull(),
});

export const dailyReports = pgTable("daily_reports", {
  workspaceId: uuid("workspace_id").notNull(),
  userId: uuid("user_id").notNull(),
  day: date().notNull(),
  did: text().default("").notNull(),
  next: text().default("").notNull(),
  blocked: text().default("").notNull(),
  unblockedAt: timestamp("unblocked_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const savedViews = pgTable("saved_views", {
  id: uuid().defaultRandom().primaryKey().notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  userId: uuid("user_id").notNull(),
  name: text().notNull(),
  query: text().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Totals and status, worked out by the database from the facts. */
export const invoiceTotals = pgView("invoice_totals", {
  invoiceId: uuid("invoice_id").notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  clientId: uuid("client_id").notNull(),
  kind: invoiceKind().notNull(),
  number: text(),
  currency: char({ length: 3 }).notNull(),
  issueDate: date("issue_date").notNull(),
  dueDate: date("due_date").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  voidedAt: timestamp("voided_at", { withTimezone: true }),
  subtotalCents: bigint("subtotal_cents", { mode: "number" }).notNull(),
  discountCents: bigint("discount_cents", { mode: "number" }).notNull(),
  taxCents: bigint("tax_cents", { mode: "number" }).notNull(),
  totalCents: bigint("total_cents", { mode: "number" }).notNull(),
  paidCents: bigint("paid_cents", { mode: "number" }).notNull(),
  balanceCents: bigint("balance_cents", { mode: "number" }).notNull(),
  status: text().notNull(),
  creditedCents: bigint("credited_cents", { mode: "number" }).notNull(),
  creditsInvoiceId: uuid("credits_invoice_id"),
}).existing();
