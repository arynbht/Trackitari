import "server-only";
import { and, asc, desc, eq, gte, isNotNull, isNull, lte, max, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { billedTime, clients, invoices, invoiceTotals, projects, tasks, timeEntries } from "@/db/schema";
import { formatMoney, hourlyAmount } from "@/domain/money";
import { sumOf, type Row, type Sheet } from "@/domain/sheet";
import { saySpan, spanFrom, type Span } from "@/domain/span";
import { formatMinutes } from "@/domain/time";
import type { Member } from "../member";
import { isApproved } from "../unbilled";
import { pricesInvoiced } from "./earnings";
import { refuseMember } from "./managers";
import type { Slot } from "./people";

export type ClientChoice = { id: string; name: string; color: string };

/** The clients there can be a report about, whoever was worked for last first. */
export async function clientsToReport(tx: Db, member: Member): Promise<ClientChoice[]> {
  return tx
    .select({ id: clients.id, name: clients.name, color: clients.color })
    .from(clients)
    .leftJoin(projects, eq(projects.clientId, clients.id))
    .leftJoin(timeEntries, eq(timeEntries.projectId, projects.id))
    .where(eq(clients.workspaceId, member.workspaceId))
    .groupBy(clients.id)
    .orderBy(sql`${desc(max(timeEntries.workDate))} nulls last`, asc(clients.name));
}

export type ClientAsked = { client: ClientChoice | null; money: boolean; span: Span };

/** Which client, which days, and whether money shows. Money stays out unless the address says so. */
export function clientAsked(params: unknown, choices: ClientChoice[], today: string): ClientAsked {
  const { client, money } = z
    .object({ client: z.string().catch(""), money: z.literal("yes").optional().catch(undefined) })
    .parse(params);
  return {
    client: choices.find((choice) => choice.id === client) ?? choices[0] ?? null,
    money: money === "yes",
    span: spanFrom(params, today),
  };
}

type Entry = Awaited<ReturnType<typeof workFor>>[number];

/** The hours are the ones charged for, so they match what the client's invoices say. */
async function workFor(tx: Db, member: Member, clientId: string, span: Span) {
  return tx
    .select({
      id: timeEntries.id,
      day: timeEntries.workDate,
      note: timeEntries.note,
      minutes: sql<number>`case when ${timeEntries.billable} then ${timeEntries.chargeMinutes} else ${timeEntries.minutes} end`,
      rateCents: timeEntries.rateCents,
      billable: timeEntries.billable,
      approved: sql<boolean>`${isApproved}`,
      projectId: projects.id,
      projectName: projects.name,
      isFixed: sql<boolean>`${projects.fixedCents} is not null`,
      inPrice: sql<boolean>`${projects.fixedCents} is not null and ${invoices.id} is null`,
      taskId: tasks.id,
      taskName: tasks.name,
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .leftJoin(tasks, eq(tasks.id, timeEntries.taskId))
    .leftJoin(billedTime, and(eq(billedTime.timeEntryId, timeEntries.id), isNull(billedTime.releasedAt)))
    .leftJoin(invoices, and(eq(invoices.id, billedTime.invoiceId), isNotNull(invoices.sentAt)))
    .where(
      and(
        eq(timeEntries.workspaceId, member.workspaceId),
        eq(projects.clientId, clientId),
        isNotNull(timeEntries.minutes),
        gte(timeEntries.workDate, span.from),
        lte(timeEntries.workDate, span.to),
      ),
    )
    .orderBy(
      asc(projects.name),
      asc(projects.id),
      sql`${tasks.position} nulls last`,
      asc(tasks.name),
      asc(timeEntries.workDate),
      asc(timeEntries.startedAt),
      asc(timeEntries.id),
    );
}

/** The credits a client was given in these days, before tax. */
async function creditsFor(tx: Db, clientId: string, { from, to }: Span) {
  const credit = {
    id: invoiceTotals.invoiceId,
    number: invoiceTotals.number,
    day: invoiceTotals.issueDate,
    on: invoices.number,
    cents: sql<number>`${invoiceTotals.subtotalCents} - ${invoiceTotals.discountCents}`.mapWith(Number),
  };
  return tx
    .select(credit)
    .from(invoiceTotals)
    .innerJoin(invoices, eq(invoices.id, invoiceTotals.creditsInvoiceId))
    .where(
      and(
        eq(invoiceTotals.clientId, clientId),
        eq(invoiceTotals.kind, "credit"),
        isNotNull(invoiceTotals.sentAt),
        isNull(invoiceTotals.voidedAt),
        gte(invoiceTotals.issueDate, from),
        lte(invoiceTotals.issueDate, to),
      ),
    )
    .orderBy(asc(invoiceTotals.issueDate), asc(invoiceTotals.number));
}

/** Nothing for hours inside a fixed price, which is a line of its own. Hours invoiced before it was agreed still count. */
function amountOf({ inPrice, billable, minutes, rateCents }: Entry): number | null {
  if (inPrice) return null;
  return billable ? hourlyAmount(minutes, rateCents) : 0;
}

function sectionsOf(work: Entry[], money: boolean) {
  const withTasks = new Set(work.filter((entry) => entry.taskId).map((entry) => entry.projectId));
  return [...Map.groupBy(work, (entry) => `${entry.projectId} ${entry.taskId}`).values()].map((entries) => {
    const [first] = entries;
    const rows = entries.map((entry): Row => ({
      key: entry.id,
      cells: [entry.day, entry.note || "Work", entry.minutes, ...(money ? [amountOf(entry)] : [])],
    }));
    const task = first?.taskName ?? (withTasks.has(first?.projectId ?? "") ? "Everything else" : "");
    return {
      group: [first?.projectName ?? "", task],
      detail: first?.isFixed ? "For a fixed price" : undefined,
      rows,
      total: ["", null, sumOf(rows, 2), ...(money ? [sumOf(rows, 3)] : [])],
    };
  });
}

/** What was done for one client in a chosen time, fit to send to them. */
export async function clientReport(
  tx: Db,
  member: Member,
  { client, money, span }: ClientAsked & { client: ClientChoice },
) {
  refuseMember(member);
  const all = await workFor(tx, member, client.id, span);
  const work = all.filter((entry) => entry.approved);
  const sections = sectionsOf(work, money);
  if (money) sections.push(...(await paperSections(tx, member, client.id, span)));
  const lines = sections.flatMap((section) => section.rows);
  const minutes = sumOf(lines, 2) ?? 0;
  const cents = sumOf(lines, 3) ?? 0;
  const sheet: Sheet = {
    title: `Work for ${client.name} ${saySpan(span)}`,
    about: money ? ["Amounts are before tax."] : [],
    days: [span.from, span.to],
    currency: member.currency,
    groups: ["Project", "Task"],
    columns: [
      { name: "Day", kind: "date" },
      { name: "What was done", kind: "text" },
      { name: "Hours", kind: "hours" },
      ...(money ? [{ name: "Amount", kind: "money" as const }] : []),
    ],
    sections,
    total: ["Total", null, minutes, ...(money ? [cents] : [])],
  };
  const waiting = all.filter((entry) => !entry.approved).reduce((sum, entry) => sum + entry.minutes, 0);
  const when = saySpan(span);
  const worth = money ? `, worth ${formatMoney(cents, member.currency)}` : "";
  return {
    title: lines.length
      ? `${formatMinutes(minutes)} for ${client.name} ${when}${worth}.`
      : `Nothing to show ${client.name} ${when}.`,
    attention: waiting ? `${formatMinutes(waiting)} more isn't approved yet, so it is left out.` : undefined,
    sheet,
    slots: slotsOf(work, money, client),
  };
}

/** The fixed prices and credits of these days, which are on paper and not in anyone's hours. */
async function paperSections(tx: Db, member: Member, clientId: string, span: Span) {
  const prices = (await pricesInvoiced(tx, member, span)).filter((price) => price.clientId === clientId);
  const credits = await creditsFor(tx, clientId, span);
  const section = (name: string, rows: Row[]) =>
    rows.length ? [{ group: [name, ""], detail: undefined, rows, total: ["", null, null, sumOf(rows, 3)] }] : [];
  return [
    ...section(
      "Fixed prices",
      prices.map((price) => ({ key: price.projectId, cells: [price.day, price.projectName, null, price.cents] })),
    ),
    ...section(
      "Credits",
      credits.map(({ id, day, number, on, cents }) => ({
        key: id,
        cells: [day, `Credit ${number ?? ""} on ${on ?? ""}`, null, -cents],
      })),
    ),
  ];
}

/** One stretch for each project, with a block for each of its tasks at each rate. */
function slotsOf(work: Entry[], money: boolean, client: ClientChoice): Slot[] {
  return [...Map.groupBy(work, (entry) => entry.projectId)].map(([id, entries]) => {
    const blocks = Map.groupBy(entries, (entry) => `${entry.taskId} ${rateOf(entry)}`);
    const add = (some: Entry[]) => some.reduce((sum, entry) => sum + entry.minutes, 0);
    return {
      id,
      name: entries[0]?.projectName ?? "",
      detail: formatMinutes(add(entries)),
      blocks: [...blocks.values()].flatMap((same) => {
        const [first] = same;
        if (!first) return [];
        const name = first.taskName ?? first.projectName;
        return { id: first.id, name, color: client.color, minutes: add(same), hourCents: money ? rateOf(first) : null };
      }),
    };
  });
}

const rateOf = ({ billable, inPrice, rateCents }: Entry): number => (billable && !inPrice ? rateCents : 0);
