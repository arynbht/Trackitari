import { and, asc, between, desc, eq, isNotNull, isNull, max, sql } from "drizzle-orm";
import { z } from "zod";
import { formatMoney } from "@/domain/money";
import { sumOf, type Row, type Section, type Sheet } from "@/domain/sheet";
import { saySpan, spanFrom, spanOnPaper, type Span } from "@/domain/span";
import { formatMinutes } from "@/domain/time";
import type { Tx } from "../db";
import type { Me } from "../me";
import { clients, expenses, invoiceLines, projects, tasks, timeEntries } from "../schema";
import { entryCents } from "../unbilled";
import { openExpenses } from "./expenses-in";
import { numberedLines, type NumberedLine } from "./numbered-lines";

export type ClientChoice = { id: string; name: string; color: string };

/** One stretch of the picture: a project, with a block for each of its tasks at each rate. */
export type Slot = {
  id: string;
  name: string;
  minutes: number;
  /** `hourCents` is null when the report says nothing about money. */
  blocks: { id: string; name: string; minutes: number; hourCents: number | null }[];
};

/** The clients there can be a report about, whoever was worked for last first. */
export async function clientsToReport(tx: Tx): Promise<ClientChoice[]> {
  return tx
    .select({ id: clients.id, name: clients.name, color: clients.color })
    .from(clients)
    .leftJoin(projects, eq(projects.clientId, clients.id))
    .leftJoin(timeEntries, eq(timeEntries.projectId, projects.id))
    .groupBy(clients.id)
    .orderBy(sql`${desc(max(timeEntries.workDate))} nulls last`, asc(clients.name));
}

export type ClientAsked = { client: ClientChoice; money: boolean; span: Span };

/** Which client, which days, and whether money shows. Money stays out unless it was asked for. */
export function clientAsked(params: unknown, choices: ClientChoice[], today: string): ClientAsked | null {
  const { client, money } = z
    .object({ client: z.string().catch(""), money: z.literal("yes").optional().catch(undefined) })
    .parse(params);
  const chosen = choices.find((choice) => choice.id === client) ?? choices[0];
  return chosen ? { client: chosen, money: money === "yes", span: spanFrom(params, today) } : null;
}

type Entry = {
  id: string;
  day: string;
  note: string;
  minutes: number;
  /** Null for hours inside a fixed price, which is a line of its own. */
  cents: number | null;
  rateCents: number;
  projectId: string;
  projectName: string;
  isFixed: boolean;
  taskId: string | null;
  taskName: string | null;
};

/** The hours are the ones charged for, so they match what the client's invoices say. */
async function hoursFor(tx: Tx, clientId: string, { from, to }: Span): Promise<Entry[]> {
  const inPrice = sql`(${projects.fixedCents} is not null and ${timeEntries.id} not in (select time_entry_id from billed_time))`;
  const rows = await tx
    .select({
      id: timeEntries.id,
      day: timeEntries.workDate,
      note: timeEntries.note,
      minutes: sql<number>`case when ${timeEntries.billable} then ${timeEntries.chargeMinutes} else ${timeEntries.minutes} end`,
      cents: sql<
        number | null
      >`case when ${inPrice} then null when ${timeEntries.billable} then ${entryCents} else 0 end`,
      rateCents: sql<number>`case when ${inPrice} or not ${timeEntries.billable} then 0 else ${timeEntries.rateCents} end`,
      projectId: projects.id,
      projectName: projects.name,
      isFixed: sql<boolean>`${projects.fixedCents} is not null`.mapWith(Boolean),
      taskId: tasks.id,
      taskName: tasks.name,
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .leftJoin(tasks, eq(tasks.id, timeEntries.taskId))
    .where(
      and(eq(projects.clientId, clientId), isNotNull(timeEntries.minutes), between(timeEntries.workDate, from, to)),
    )
    .orderBy(
      asc(projects.name),
      sql`${tasks.position} nulls last`,
      asc(tasks.name),
      asc(timeEntries.workDate),
      asc(timeEntries.startedAt),
      asc(timeEntries.id),
    );
  return rows;
}

/** What is on the client's invoices and not in the log: prices, expenses, lines the person wrote, and older hours. */
async function onlyOnInvoices(tx: Tx, me: Me, clientId: string, { from, to }: Span): Promise<NumberedLine[]> {
  const day = sql`case when ${invoiceLines.minutes} is null and ${invoiceLines.expenseId} is null then invoices.issue_date else coalesce(${invoiceLines.workDate}, invoices.issue_date) end`;
  return numberedLines(
    tx,
    me,
    and(eq(clients.id, clientId), isNull(invoiceLines.timeEntryId), sql`${day} between ${from} and ${to}`),
  );
}

const entryOf = (line: NumberedLine): Entry => ({
  id: line.id,
  day: line.workDate ?? line.issueDate,
  note: line.description,
  minutes: line.minutes ?? 0,
  cents: line.amountCents,
  rateCents: line.rateCents ?? 0,
  projectId: line.projectId ?? "",
  projectName: line.projectName ?? "Other work",
  isFixed: false,
  taskId: null,
  taskName: null,
});

function sectionsOf(work: Entry[], money: boolean): Section[] {
  const withTasks = new Set(work.filter((entry) => entry.taskId).map((entry) => entry.projectId));
  return [...Map.groupBy(work, (entry) => `${entry.projectId} ${entry.taskId}`).values()].map((entries) => {
    const [first] = entries;
    const rows = entries.map((entry): Row => ({
      key: entry.id,
      cells: [entry.day, entry.note || "Work", entry.minutes, ...(money ? [entry.cents] : [])],
    }));
    const task = first?.taskName ?? (withTasks.has(first?.projectId ?? "") ? "Everything else" : "");
    return {
      group: [first?.projectName ?? "", task],
      detail: first?.isFixed ? "For a fixed price" : undefined,
      rows,
      total: ["Total", null, sumOf(rows, 2), ...(money ? [sumOf(rows, 3)] : [])],
    };
  });
}

/** What the client pays back, on the day it was spent, whether or not it is on an invoice yet. */
async function expensesFor(tx: Tx, clientId: string, span: Span, onPaper: NumberedLine[]): Promise<Section[]> {
  const billed = onPaper
    .filter((line) => line.expenseId)
    .map((line) => ({ ...line, date: line.workDate ?? line.issueDate, chargeCents: line.amountCents }));
  const open = await openExpenses(tx, span, eq(expenses.clientId, clientId));
  const rows = [...billed, ...open]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(({ id, date, description, chargeCents }): Row => ({ key: id, cells: [date, description, null, chargeCents] }));
  return rows.length ? [{ group: ["Expenses", ""], rows, total: ["Total", null, null, sumOf(rows, 3)] }] : [];
}

/** Prices and lines with no hours, each on the day its invoice is dated. */
function pricesOf(lines: NumberedLine[]): Section[] {
  const rows = lines.map((line): Row => ({
    key: line.id,
    cells: [line.issueDate, line.priceOf ? (line.projectName ?? "") : line.description, null, line.amountCents],
  }));
  return rows.length
    ? [{ group: ["Prices and other lines", ""], rows, total: ["Total", null, null, sumOf(rows, 3)] }]
    : [];
}

/** What was done for one client in a chosen time, fit to send to them. */
export async function clientReport(tx: Tx, me: Me, { client, money, span }: ClientAsked) {
  const onPaper = await onlyOnInvoices(tx, me, client.id, span);
  const olderHours = onPaper.filter((line) => line.minutes !== null).map(entryOf);
  const work = [...(await hoursFor(tx, client.id, span)), ...olderHours];
  const sections = [
    ...sectionsOf(work, money),
    ...(money ? await expensesFor(tx, client.id, span, onPaper) : []),
    ...(money ? pricesOf(onPaper.filter((line) => line.minutes === null && !line.expenseId)) : []),
  ];
  const lines = sections.flatMap((section) => section.rows);
  const minutes = sumOf(lines, 2) ?? 0;
  const cents = sumOf(lines, 3) ?? 0;
  const sheet: Sheet = {
    title: `Work for ${client.name}, ${spanOnPaper(span)}`,
    about: money ? ["Amounts are before tax, and before any discount or credit."] : [],
    file: `Work for ${[...client.name].slice(0, 60).join("")} ${span.from} to ${span.to}`,
    days: [span.from, span.to],
    currency: me.currency,
    groups: ["Project", "Task"],
    columns: [
      { name: "Day", kind: "date" },
      { name: "What was done", kind: "text" },
      { name: "Hours", kind: "hours" },
      ...(money ? [{ name: "Amount", kind: "money" as const }] : []),
    ],
    sections,
    total: ["All of it", null, minutes, ...(money ? [cents] : [])],
  };
  const when = saySpan(span);
  const worth = money ? `, worth ${formatMoney(cents, me.currency)}` : "";
  const title = lines.length
    ? `${formatMinutes(minutes)} for ${client.name} ${when}${worth}.`
    : `Nothing to show ${client.name} ${when}.`;
  return { title, sheet, slots: slotsOf(work, money) };
}

const add = (entries: Entry[]) => entries.reduce((sum, entry) => sum + entry.minutes, 0);

const slotsOf = (work: Entry[], money: boolean): Slot[] =>
  [...Map.groupBy(work, (entry) => entry.projectId)].map(([id, entries]) => ({
    id,
    name: entries[0]?.projectName ?? "",
    minutes: add(entries),
    blocks: [...Map.groupBy(entries, (entry) => `${entry.taskId} ${entry.rateCents}`)].map(([key, same]) => ({
      id: key,
      name:
        same[0]?.taskName ?? (entries.some((entry) => entry.taskId) ? "Everything else" : (same[0]?.projectName ?? "")),
      minutes: add(same),
      hourCents: money ? (same[0]?.rateCents ?? 0) : null,
    })),
  }));
