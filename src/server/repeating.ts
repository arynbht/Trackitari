import "server-only";
import { and, asc, eq, isNull, max, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { clients, invoiceLines, invoices, recurringInvoices } from "@/db/schema";
import { formatMoney } from "@/domain/money";
import { aMonthOf, covers, LAST_DAY, nextAfter, onDayOf, onOrAfter, type Every } from "@/domain/repeat";
import { localDate } from "@/domain/time";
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
} & Rhythm;

/** Every month needs only a day. The others also need to know which week, quarter or time of the year. */
export type Rhythm =
  | { every: "month"; dayOfMonth: number }
  /** The next bill's own date. The ones after it follow from that. */
  | { every: Exclude<Every, "month">; nextOn: string };

export type RepeatingRow = Awaited<ReturnType<typeof listRepeating>>[number];

/** When a bill is next due, and the day of the month it keeps to. `old` is how the bill was before. */
function dates(rhythm: Rhythm, today: string, old?: Pick<Repeating, "every" | "nextOn">) {
  const { every } = rhythm;
  if (every === "month") {
    const { dayOfMonth } = rhythm;
    // A quarter or a year that was billed already runs until the old next day, so the months start there.
    const from = old && old.nextOn > today ? old.nextOn : today;
    // The month it is next due in stays, so changing the day neither skips a month nor bills one twice.
    const nextOn =
      old?.every === "month" ? onDayOf(old.nextOn, dayOfMonth) : onOrAfter(onDayOf(from, dayOfMonth), every, from);
    return { every, dayOfMonth, nextOn };
  }
  const { nextOn } = rhythm;
  const kept = old?.every === every && old.nextOn === nextOn;
  if (nextOn < today && !kept) throw new Refusal("Choose today or a later day for the next bill.");
  if (every === "week") return { every, dayOfMonth: null, nextOn };
  const dayOfMonth = Number(nextOn.slice(8));
  if (dayOfMonth > LAST_DAY) throw new Refusal("Choose a day from 1 to 28, so every month has it.");
  return { every, dayOfMonth, nextOn };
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
      every: recurringInvoices.every,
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
  const total = Math.round(running.reduce((sum, row) => sum + aMonthOf(row.amountCents, row.every), 0));
  if (running.every((row) => row.every === "month")) return `${formatMoney(total, currency)} comes in every month.`;
  return `About ${formatMoney(Math.round(total / 100) * 100, currency)} comes in a month.`;
}

export async function saveRepeating(tx: Db, member: Member, input: RepeatingInput): Promise<string> {
  const { id, clientId, description, amountCents, ...rhythm } = input;
  const details = { clientId, description, amountCents };
  const today = localDate(now(), member.timezone);
  if (id) {
    const old = await hold(tx, member, id);
    await tx
      .update(recurringInvoices)
      .set({ ...details, ...dates(rhythm, today, old) })
      .where(eq(recurringInvoices.id, id));
    return id;
  }
  const [made] = await tx
    .insert(recurringInvoices)
    .values({ workspaceId: member.workspaceId, ...details, ...dates(rhythm, today) })
    .returning({ id: recurringInvoices.id });
  if (!made) throw new Error("The repeating bill was not saved");
  return made.id;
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

/** What came due while it was paused is not billed. It goes on from the next one. */
export async function resumeRepeating(tx: Db, member: Member, id: string): Promise<void> {
  const { pausedAt, nextOn, every } = await hold(tx, member, id);
  if (!pausedAt) return;
  await tx
    .update(recurringInvoices)
    .set({ pausedAt: null, nextOn: onOrAfter(nextOn, every, localDate(now(), member.timezone)) })
    .where(eq(recurringInvoices.id, id));
}

/**
 * Puts one due bill on the client's draft and returns that invoice, or null when nothing is due.
 * The nightly job calls this with nobody signed in, so the workspace comes from the row itself.
 */
export async function billRepeating(tx: Db, id: string, today: string): Promise<string | null> {
  const [due] = await tx.select().from(recurringInvoices).where(eq(recurringInvoices.id, id)).for("update");
  if (!due || due.pausedAt || due.nextOn > today) return null;
  const invoiceId = await draftFor(tx, due, today);
  await addLine(tx, invoiceId, due);
  await tx
    .update(recurringInvoices)
    .set({ nextOn: nextAfter(due.nextOn, due.every) })
    .where(eq(recurringInvoices.id, id));
  return invoiceId;
}

/** The client's open draft, or a new one. The client's row is held as `draftInvoice` holds it, so one is made. */
async function draftFor(tx: Db, { workspaceId, clientId }: Repeating, today: string): Promise<string> {
  await tx.select({ id: clients.id }).from(clients).where(eq(clients.id, clientId)).for("update");
  const [open] = await tx
    .select({ id: invoices.id })
    .from(invoices)
    .where(and(eq(invoices.clientId, clientId), eq(invoices.kind, "invoice"), isNull(invoices.sentAt)))
    .limit(1)
    .for("update");
  if (open) return open.id;
  const terms = sql<string>`${today}::date + (select coalesce(c.payment_terms_days, w.payment_terms_days)
    from public.clients c join public.workspaces w on w.id = c.workspace_id where c.id = ${clientId})`;
  const currency = sql<string>`(select currency from public.workspaces where id = ${workspaceId})`;
  const [made] = await tx
    .insert(invoices)
    .values({ workspaceId, clientId, currency, issueDate: today, dueDate: terms })
    .returning({ id: invoices.id });
  if (!made) throw new Error("The draft was not made");
  return made.id;
}

async function addLine(tx: Db, invoiceId: string, due: Repeating) {
  const { workspaceId, description, amountCents, nextOn, every } = due;
  const [last] = await tx
    .select({ position: max(invoiceLines.position) })
    .from(invoiceLines)
    .where(eq(invoiceLines.invoiceId, invoiceId));
  await tx.insert(invoiceLines).values({
    workspaceId,
    invoiceId,
    position: (last?.position ?? 0) + 1,
    description: `${description}, ${covers(nextOn, every)}`,
    amountCents,
  });
}
