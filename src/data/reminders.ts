import { and, asc, eq, gt, isNotNull, isNull, lt, lte, notInArray, sql } from "drizzle-orm";
import {
  lastWorkDay,
  monthToBill,
  nextReminder,
  type NextReminder,
  type RemindedInvoice,
  type ReminderKind,
} from "@/domain/reminder";
import { localDate } from "@/domain/time";
import type { Tx } from "./db";
import { onInvoices } from "./drafts";
import type { Me } from "./me";
import { draftsMade, type MadeDraft } from "./repeating";
import { clients, daysOff, invoiceLines, invoices, invoiceTotals, projects, reminders, timeEntries } from "./schema";
import { loadSettings } from "./settings";
import { canBill, entryCents } from "./unbilled";

/** An unpaid invoice that is nearly due or late, and the reminder that comes next. */
export type ToRemind = RemindedInvoice & {
  id: string;
  clientName: string;
  email: string;
  next: NextReminder;
};

/** The one that has waited longest first. Give an id for one invoice only. */
export async function invoicesToRemind(tx: Tx, me: Me, now: Date, id?: string): Promise<ToRemind[]> {
  const rows = await tx
    .select({
      id: invoices.id,
      printedNumber: sql<string>`${invoices.printedNumber}`,
      clientName: clients.name,
      email: clients.email,
      fromName: invoices.fromName,
      dueDate: sql<string>`${invoices.dueDate}`,
      currency: invoices.currency,
      totalCents: invoiceTotals.totalCents,
      balanceCents: invoiceTotals.balanceCents,
    })
    .from(invoices)
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .innerJoin(invoiceTotals, eq(invoiceTotals.invoiceId, invoices.id))
    .where(
      and(
        isNotNull(invoices.issuedAt),
        isNull(invoices.voidedAt),
        gt(invoiceTotals.balanceCents, 0),
        id ? eq(invoices.id, id) : undefined,
      ),
    )
    .orderBy(asc(invoices.dueDate), asc(invoices.number));
  const written = await tx.select().from(reminders).orderBy(asc(reminders.writtenAt));
  return rows.flatMap((row) => {
    const own = written
      .filter((reminder) => reminder.invoiceId === row.id)
      .map(({ kind, writtenAt }) => ({ kind, on: localDate(writtenAt, me.timezone) }));
    const next = nextReminder(row.dueDate, own, localDate(now, me.timezone));
    return next ? [{ ...row, written: own, next }] : [];
  });
}

export async function noteReminded(tx: Tx, invoiceId: string, kind: ReminderKind, now: Date): Promise<void> {
  await tx.insert(reminders).values({ invoiceId, kind, writtenAt: now });
}

export type MonthEnd = { lastDay: string; over: boolean; minutes: number; cents: number };

export type Waiting = {
  drafts: MadeDraft[];
  invoices: ToRemind[];
  /** Hours of the month that are on no invoice and no draft. */
  monthEnd: MonthEnd | null;
  /** The last day worked, when nothing was logged on it. */
  noTimeOn: string | null;
};

/** What the person may want to hear about. Each kind of reminder can be turned off in Settings. */
export async function whatWaits(tx: Tx, me: Me, now: Date): Promise<Waiting> {
  const today = localDate(now, me.timezone);
  const { remindInvoices, remindMonthEnd, remindNoTime, workDays } = await loadSettings(tx);
  return {
    drafts: await draftsMade(tx),
    invoices: remindInvoices ? await invoicesToRemind(tx, me, now) : [],
    monthEnd: remindMonthEnd ? await unbilledMonth(tx, today) : null,
    noTimeOn: remindNoTime ? await emptyWorkDay(tx, lastWorkDay(today, workDays)) : null,
  };
}

async function unbilledMonth(tx: Tx, today: string): Promise<MonthEnd | null> {
  const month = monthToBill(today);
  if (!month) return null;
  const [sum] = await tx
    .select({
      minutes: sql<number>`coalesce(sum(${timeEntries.minutes}), 0)`,
      cents: sql<number>`coalesce(sum(${entryCents}), 0)`,
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .where(
      and(
        canBill,
        lte(timeEntries.workDate, month.lastDay),
        notInArray(timeEntries.id, onInvoices(tx, invoiceLines.timeEntryId)),
      ),
    );
  return sum?.minutes ? { ...month, ...sum } : null;
}

/** Someone who was off, or hadn't started logging by then, has missed nothing. */
async function emptyWorkDay(tx: Tx, day: string | null): Promise<string | null> {
  if (!day || (await tx.$count(daysOff, eq(daysOff.day, day)))) return null;
  const onThatDay = await tx.$count(timeEntries, eq(timeEntries.workDate, day));
  const before = await tx.$count(timeEntries, lt(timeEntries.workDate, day));
  return onThatDay === 0 && before > 0 ? day : null;
}
