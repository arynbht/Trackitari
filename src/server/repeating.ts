import "server-only";
import { and, asc, eq, isNull, max, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { clients, invoiceLines, invoices, recurringInvoices, workspaces } from "@/db/schema";
import { formatMoney } from "@/domain/money";
import { addDays, localDate } from "@/domain/time";
import { Refusal } from "./action";
import { now } from "./clock";
import type { Member } from "./member";

type Repeating = typeof recurringInvoices.$inferSelect;

const GONE = "That repeating bill isn't there any more. Reload the page.";

export type RepeatingInput = {
  /** Null for a new one. */
  id: string | null;
  clientId: string;
  description: string;
  amountCents: number;
  /** 1 to 28, so every month has it. */
  dayOfMonth: number;
};

export type RepeatingRow = Awaited<ReturnType<typeof listRepeating>>[number];

/** The same day a month later. Only for days every month has. */
const monthAfter = (date: string) => addDays(`${date.slice(0, 8)}01`, 31).slice(0, 8) + date.slice(8);

const inMonthOf = (date: string, dayOfMonth: number) => date.slice(0, 8) + String(dayOfMonth).padStart(2, "0");

/** The first such day from today on, today included. */
function firstDue(today: string, dayOfMonth: number): string {
  const thisMonth = inMonthOf(today, dayOfMonth);
  return thisMonth >= today ? thisMonth : monthAfter(thisMonth);
}

export async function listRepeating(tx: Db, member: Member) {
  const rows = await tx
    .select({
      id: recurringInvoices.id,
      clientId: clients.id,
      clientName: clients.name,
      color: clients.color,
      description: recurringInvoices.description,
      amountCents: recurringInvoices.amountCents,
      dayOfMonth: recurringInvoices.dayOfMonth,
      nextOn: recurringInvoices.nextOn,
      pausedAt: recurringInvoices.pausedAt,
    })
    .from(recurringInvoices)
    .innerJoin(clients, eq(clients.id, recurringInvoices.clientId))
    .where(eq(recurringInvoices.workspaceId, member.workspaceId))
    .orderBy(asc(clients.name), asc(recurringInvoices.description), asc(recurringInvoices.id));
  return rows.map(({ pausedAt, ...row }) => ({ ...row, paused: pausedAt !== null }));
}

export function monthlyHeadline(rows: RepeatingRow[], currency: string): string {
  if (!rows.length) return "Nothing repeats yet.";
  const running = rows.filter((row) => !row.paused);
  if (!running.length) return "Every repeating bill is paused.";
  const total = running.reduce((sum, row) => sum + row.amountCents, 0);
  return `${formatMoney(total, currency)} comes in every month.`;
}

export async function saveRepeating(tx: Db, member: Member, { id, ...details }: RepeatingInput): Promise<string> {
  if (id) return changeRepeating(tx, member, id, details);
  const nextOn = firstDue(localDate(now(), member.timezone), details.dayOfMonth);
  const [made] = await tx
    .insert(recurringInvoices)
    .values({ workspaceId: member.workspaceId, ...details, nextOn })
    .returning({ id: recurringInvoices.id });
  if (!made) throw new Error("The repeating bill was not saved");
  return made.id;
}

/** The month it is next due in stays, so changing the day neither skips a month nor bills one twice. */
async function changeRepeating(tx: Db, member: Member, id: string, details: Omit<RepeatingInput, "id">) {
  const { nextOn } = await hold(tx, member, id);
  await tx
    .update(recurringInvoices)
    .set({ ...details, nextOn: inMonthOf(nextOn, details.dayOfMonth) })
    .where(eq(recurringInvoices.id, id));
  return id;
}

async function hold(tx: Db, member: Member, id: string): Promise<Repeating> {
  const [row] = await tx
    .select()
    .from(recurringInvoices)
    .where(and(eq(recurringInvoices.id, id), eq(recurringInvoices.workspaceId, member.workspaceId)))
    .for("update");
  if (!row) throw new Refusal(GONE);
  return row;
}

export async function pauseRepeating(tx: Db, member: Member, id: string): Promise<void> {
  const { pausedAt } = await hold(tx, member, id);
  if (pausedAt) return;
  await tx.update(recurringInvoices).set({ pausedAt: now() }).where(eq(recurringInvoices.id, id));
}

export async function resumeRepeating(tx: Db, member: Member, id: string): Promise<void> {
  const { pausedAt, nextOn, dayOfMonth } = await hold(tx, member, id);
  if (!pausedAt) return;
  const fromToday = firstDue(localDate(now(), member.timezone), dayOfMonth);
  await tx
    .update(recurringInvoices)
    .set({ pausedAt: null, nextOn: nextOn > fromToday ? nextOn : fromToday })
    .where(eq(recurringInvoices.id, id));
}

/**
 * Puts one due month on the client's draft and returns that invoice, or null when nothing is due.
 * The nightly job calls this with nobody signed in, so the workspace comes from the row itself.
 */
export async function billRepeating(tx: Db, id: string, today: string): Promise<string | null> {
  const [due] = await tx.select().from(recurringInvoices).where(eq(recurringInvoices.id, id)).for("update");
  if (!due || due.pausedAt || due.nextOn > today) return null;
  const invoiceId = await draftFor(tx, due, today);
  await addLine(tx, invoiceId, due);
  await tx
    .update(recurringInvoices)
    .set({ nextOn: monthAfter(due.nextOn) })
    .where(eq(recurringInvoices.id, id));
  return invoiceId;
}

/** The client's open draft, or a new one. The client's row is held as `draftInvoice` holds it, so one is made. */
async function draftFor(tx: Db, { workspaceId, clientId }: Repeating, today: string): Promise<string> {
  await tx.select({ id: clients.id }).from(clients).where(eq(clients.id, clientId)).for("update");
  const [open] = await tx
    .select({ id: invoices.id })
    .from(invoices)
    .where(and(eq(invoices.clientId, clientId), isNull(invoices.sentAt)))
    .limit(1)
    .for("update");
  if (open) return open.id;
  const terms = sql<string>`${today}::date + (select coalesce(c.payment_terms_days, w.payment_terms_days)
    from public.clients c join public.workspaces w on w.id = c.workspace_id where c.id = ${clientId})`;
  const [workspace] = await tx
    .select({ currency: workspaces.currency })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  const [made] = await tx
    .insert(invoices)
    .values({ workspaceId, clientId, currency: workspace?.currency, issueDate: today, dueDate: terms })
    .returning({ id: invoices.id });
  if (!made) throw new Error("The draft was not made");
  return made.id;
}

async function addLine(tx: Db, invoiceId: string, { workspaceId, description, amountCents, nextOn }: Repeating) {
  const [last] = await tx
    .select({ position: max(invoiceLines.position) })
    .from(invoiceLines)
    .where(eq(invoiceLines.invoiceId, invoiceId));
  await tx.insert(invoiceLines).values({
    workspaceId,
    invoiceId,
    position: (last?.position ?? 0) + 1,
    description: `${description}, ${monthName(nextOn)}`,
    amountCents,
  });
}

/** "2026-10-01" is "October 2026". */
const monthName = (date: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" }).format(
    new Date(`${date}T00:00:00Z`),
  );
