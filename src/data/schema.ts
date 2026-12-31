import { customType, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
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
