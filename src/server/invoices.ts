import "server-only";
import { and, asc, desc, eq, inArray, isNull, max, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import {
  billedExpenses,
  billedTime,
  clients,
  expenses,
  invoiceLines,
  invoices,
  invoiceTotals,
  projects,
  timeEntries,
  workspaces,
} from "@/db/schema";
import { formatMileRate, formatMiles } from "@/domain/mileage";
import { hourlyAmount } from "@/domain/money";
import { addDays, daysBetween, localDate } from "@/domain/time";
import { Refusal } from "./action";
import type { Member } from "./member";
import { isApproved } from "./unbilled";

type Invoice = typeof invoices.$inferSelect;
type NewLine = typeof invoiceLines.$inferInsert;

const GONE = "That invoice isn't there any more. Reload the page.";

/** The invoice, held so nobody else can change it until this is done. */
export async function hold(tx: Db, member: Member, id: string): Promise<Invoice> {
  const [invoice] = await tx
    .select()
    .from(invoices)
    .where(and(eq(invoices.id, id), eq(invoices.workspaceId, member.workspaceId)))
    .for("update");
  if (!invoice) throw new Refusal(GONE);
  return invoice;
}

export async function holdDraft(tx: Db, member: Member, id: string): Promise<Invoice> {
  const invoice = await hold(tx, member, id);
  if (invoice.sentAt) throw new Refusal("This invoice was already sent, so it can't be changed. Void it instead.");
  return invoice;
}

/** What an invoice adds up to right now, from the one place that works it out. */
export async function totalsOf(tx: Db, id: string) {
  const [totals] = await tx.select().from(invoiceTotals).where(eq(invoiceTotals.invoiceId, id));
  if (!totals) throw new Refusal(GONE);
  return totals;
}

async function unbilledWork(tx: Db, clientId: string) {
  const time = await tx
    .select({
      id: timeEntries.id,
      heading: projects.name,
      workDate: timeEntries.workDate,
      note: timeEntries.note,
      /** What is charged, not what was worked, so the hours on the invoice add up to its amounts. */
      minutes: sql<number>`${timeEntries.chargeMinutes}`,
      rateCents: timeEntries.rateCents,
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .leftJoin(billedTime, and(eq(billedTime.timeEntryId, timeEntries.id), isNull(billedTime.releasedAt)))
    .where(
      and(
        eq(projects.clientId, clientId),
        eq(timeEntries.billable, true),
        // A fixed price is billed instead of the hours, also of those logged before there was one.
        isNull(projects.fixedCents),
        sql`${timeEntries.minutes} is not null`,
        isNull(billedTime.id),
        isApproved,
      ),
    )
    .orderBy(asc(projects.name), asc(timeEntries.workDate), asc(timeEntries.startedAt), asc(timeEntries.id))
    .for("update", { of: timeEntries });
  const spent = await tx
    .select({
      id: expenses.id,
      heading: projects.name,
      workDate: expenses.spentOn,
      description: expenses.description,
      amountCents: expenses.amountCents,
      milesTenths: expenses.milesTenths,
      mileRateTenths: expenses.mileRateTenths,
    })
    .from(expenses)
    .innerJoin(projects, eq(projects.id, expenses.projectId))
    .leftJoin(billedExpenses, and(eq(billedExpenses.expenseId, expenses.id), isNull(billedExpenses.releasedAt)))
    .where(and(eq(projects.clientId, clientId), eq(expenses.billable, true), isNull(billedExpenses.id)))
    .orderBy(asc(expenses.spentOn), asc(expenses.id))
    .for("update", { of: expenses });
  return { time, spent };
}

type Described = Pick<typeof expenses.$inferSelect, "description" | "milesTenths" | "mileRateTenths">;

/** Miles say how many and at what rate, as hours do on their own lines. */
function describeExpense({ description, milesTenths, mileRateTenths }: Described, currency: string): string {
  if (!milesTenths || !mileRateTenths) return description;
  return `${description}, ${formatMiles(milesTenths)} at ${formatMileRate(mileRateTenths, currency)} a mile`;
}

/** The client, held so that two people drafting at once make one invoice. */
export async function holdClient(tx: Db, member: Member, clientId: string): Promise<{ name: string }> {
  const [client] = await tx
    .select({ name: clients.name })
    .from(clients)
    .where(and(eq(clients.id, clientId), eq(clients.workspaceId, member.workspaceId)))
    .for("update");
  if (!client) throw new Refusal("You don't have access to bill that client.");
  return client;
}

/** The client's open draft, or a new one. Hold the client first. */
export async function openDraft(tx: Db, member: Member, clientId: string, now: Date): Promise<Invoice> {
  const [draft] = await tx
    .select()
    .from(invoices)
    .where(and(eq(invoices.clientId, clientId), eq(invoices.kind, "invoice"), isNull(invoices.sentAt)))
    .limit(1);
  if (draft) return draft;
  const issueDate = localDate(now, member.timezone);
  const terms = sql<string>`${issueDate}::date + (select coalesce(c.payment_terms_days, w.payment_terms_days)
    from public.clients c join public.workspaces w on w.id = c.workspace_id where c.id = ${clientId})`;
  const [made] = await tx
    .insert(invoices)
    .values({
      workspaceId: member.workspaceId,
      clientId,
      currency: member.currency,
      issueDate,
      dueDate: terms,
      createdBy: member.userId,
    })
    .returning();
  if (!made) throw new Error("The draft was not made");
  return made;
}

/**
 * Puts everything a client hasn't been billed for on their draft: the open one, or a new one. With
 * nothing to bill it refuses, unless an empty draft to write on is what was asked for.
 */
export async function draftInvoice(
  tx: Db,
  member: Member,
  clientId: string,
  now: Date,
  { emptyIsFine = false } = {},
): Promise<string> {
  const client = await holdClient(tx, member, clientId);
  const { time, spent } = await unbilledWork(tx, clientId);
  const draft = await openDraft(tx, member, clientId, now);
  const { workspaceId } = member;
  const [last] = await tx
    .select({ position: max(invoiceLines.position) })
    .from(invoiceLines)
    .where(eq(invoiceLines.invoiceId, draft.id));
  let position = last?.position ?? 0;
  if (!time.length && !spent.length) {
    if (position === 0 && !emptyIsFine) throw new Refusal(`There is nothing to bill ${client.name} for yet.`);
    return draft.id;
  }

  const base = () => ({ id: crypto.randomUUID(), workspaceId, invoiceId: draft.id, position: ++position });
  const timeLines = time.map((entry) => ({
    ...base(),
    heading: entry.heading,
    workDate: entry.workDate,
    description: entry.note.slice(0, 2000),
    minutes: entry.minutes,
    rateCents: entry.rateCents,
    amountCents: hourlyAmount(entry.minutes, entry.rateCents),
  }));
  const spentLines = spent.map(({ heading, workDate, amountCents, ...expense }) => {
    const description = describeExpense(expense, draft.currency);
    return { ...base(), heading, workDate, description, amountCents };
  });
  const lines: NewLine[] = [...timeLines, ...spentLines];
  await tx.insert(invoiceLines).values(lines);
  const link = (line?: { id: string }) => ({ workspaceId, invoiceId: draft.id, lineId: line?.id });
  if (time.length) {
    await tx.insert(billedTime).values(time.map(({ id }, i) => ({ ...link(timeLines[i]), timeEntryId: id })));
  }
  if (spent.length) {
    await tx.insert(billedExpenses).values(spent.map(({ id }, i) => ({ ...link(spentLines[i]), expenseId: id })));
  }
  return draft.id;
}

export type DraftInput = { termsDays: number; discountCents: number; taxBasisPoints: number; note: string };

export async function updateDraft(tx: Db, member: Member, id: string, input: DraftInput): Promise<void> {
  const draft = await holdDraft(tx, member, id);
  const { termsDays, ...rest } = input;
  await tx
    .update(invoices)
    .set({ ...rest, dueDate: addDays(draft.issueDate, termsDays) })
    .where(eq(invoices.id, id));
  const totals = await totalsOf(tx, id);
  if (totals.discountCents > totals.subtotalCents) throw new Refusal("The discount is more than the invoice.");
}

export type LineInput = { id?: string; description: string; amountCents?: number };

/** Adds a line of your own, or changes one. The amount of an hourly line comes from its time. */
export async function saveLine(tx: Db, member: Member, invoiceId: string, line: LineInput): Promise<void> {
  await holdDraft(tx, member, invoiceId);
  if (!line.id) {
    if (line.amountCents === undefined) throw new Refusal("Enter an amount for this line.");
    await tx.insert(invoiceLines).values({
      workspaceId: member.workspaceId,
      invoiceId,
      position: sql`(select coalesce(max(position), 0) + 1 from public.invoice_lines where invoice_id = ${invoiceId})`,
      description: line.description,
      amountCents: line.amountCents,
    });
    return;
  }
  const ownAmount = sql`case when ${invoiceLines.minutes} is null
    then coalesce(${line.amountCents ?? null}::bigint, ${invoiceLines.amountCents}) else ${invoiceLines.amountCents} end`;
  const changed = await tx
    .update(invoiceLines)
    .set({ description: line.description, amountCents: ownAmount })
    .where(and(eq(invoiceLines.id, line.id), eq(invoiceLines.invoiceId, invoiceId)))
    .returning({ id: invoiceLines.id });
  if (!changed.length) throw new Refusal("That line isn't there any more. Reload the page.");
}

/** Takes a line off a draft. The hour or expense behind it goes back to not billed. */
export async function removeLine(tx: Db, member: Member, invoiceId: string, lineId: string): Promise<void> {
  await holdDraft(tx, member, invoiceId);
  await tx.delete(invoiceLines).where(and(eq(invoiceLines.id, lineId), eq(invoiceLines.invoiceId, invoiceId)));
}

export async function deleteDraft(tx: Db, member: Member, id: string): Promise<void> {
  await holdDraft(tx, member, id);
  await tx.delete(invoices).where(eq(invoices.id, id));
}

/** The client an invoice is for, held first and in the order drafting holds them, so neither waits on the other. */
export const holdClientOf = (tx: Db, id: string) =>
  tx
    .select({ id: clients.id })
    .from(clients)
    .where(inArray(clients.id, tx.select({ id: invoices.clientId }).from(invoices).where(eq(invoices.id, id))))
    .for("update");

/**
 * Numbers an invoice, dates it today and locks it. The number is taken in the same transaction,
 * so a send that fails leaves no gap.
 */
export async function sendInvoice(tx: Db, member: Member, id: string, now: Date): Promise<string> {
  await holdClientOf(tx, id);
  const draft = await holdDraft(tx, member, id);
  const totals = await totalsOf(tx, id);
  if (totals.totalCents <= 0) throw new Refusal("This invoice comes to nothing. Add a line before you send it.");
  const issueDate = localDate(now, member.timezone);
  const [sent] = await tx
    .update(invoices)
    .set({
      number: sql`public.take_invoice_number(${member.workspaceId})`,
      issueDate,
      dueDate: addDays(issueDate, daysBetween(draft.issueDate, draft.dueDate)),
      periodStart: sql`(select min(work_date) from public.invoice_lines where invoice_id = ${id})`,
      periodEnd: sql`(select max(work_date) from public.invoice_lines where invoice_id = ${id})`,
      sentAt: now,
    })
    .where(eq(invoices.id, id))
    .returning({ number: invoices.number });
  if (!sent?.number) throw new Error("The invoice got no number");
  return sent.number;
}

/** Cancels a sent invoice or credit for good. Its hours go back to not billed, by the database's own rule. */
export async function voidInvoice(tx: Db, member: Member, id: string, reason: string, now: Date): Promise<void> {
  const invoice = await hold(tx, member, id);
  if (!invoice.sentAt) throw new Refusal("This is still a draft. Delete it instead.");
  if (invoice.voidedAt) return;
  const { paidCents } = await totalsOf(tx, id);
  if (paidCents !== 0) throw new Refusal("This invoice has been paid, in part or in full, so it can't be voided.");
  await tx.update(invoices).set({ voidedAt: now, voidReason: reason }).where(eq(invoices.id, id));
}

export type InvoiceRow = Awaited<ReturnType<typeof listInvoices>>[number];

/** Every invoice and credit, or one client's, the newest first and drafts on top. */
export async function listInvoices(tx: Db, member: Member, clientId?: string) {
  const { invoiceId, number, issueDate, dueDate, totalCents, creditedCents, balanceCents, status, currency } =
    invoiceTotals;
  const { creditsInvoiceId } = invoiceTotals;
  return tx
    .select({
      id: invoiceId,
      number,
      issueDate,
      dueDate,
      totalCents,
      creditedCents,
      balanceCents,
      paidCents: invoiceTotals.paidCents,
      status: sql<InvoiceStatus>`${status}`,
      currency,
      /** The number of the invoice a credit is for. */
      creditFor: sql<string | null>`(select i.number from public.invoices i where i.id = ${creditsInvoiceId})`,
      clientId: clients.id,
      clientName: clients.name,
      color: clients.color,
    })
    .from(invoiceTotals)
    .innerJoin(clients, eq(clients.id, invoiceTotals.clientId))
    .where(
      and(
        eq(invoiceTotals.workspaceId, member.workspaceId),
        clientId ? eq(invoiceTotals.clientId, clientId) : undefined,
      ),
    )
    .orderBy(sql`${invoiceTotals.sentAt} desc nulls first`, desc(number));
}

/** A credit that was sent is just "credit": nobody owes anything on it. */
export type InvoiceStatus = "draft" | "sent" | "overdue" | "paid" | "void" | "credit";

/** The words at the foot of an invoice and who it is from. */
export async function sender(tx: Db, workspaceId: string) {
  const [row] = await tx
    .select({ name: workspaces.name, address: workspaces.address, footer: workspaces.invoiceFooter })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  if (!row) throw new Refusal(GONE);
  return row;
}
