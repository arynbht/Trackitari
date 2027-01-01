import { and, asc, desc, eq, inArray, isNull, lte, or } from "drizzle-orm";
import { covers, LAST_DAY, nextAfter, onDayOf, onOrAfter, type Every } from "@/domain/repeat";
import { localDate } from "@/domain/time";
import type { Tx } from "./db";
import { addToDraft, canceledRepeats, draftsInOtherMoney, hourLines } from "./drafts";
import type { Me } from "./me";
import { Refusal } from "./refusal";
import { clients, invoices, invoiceTotals, repeatingBills, repeatingLines, repeatingRuns } from "./schema";

type Bill = typeof repeatingBills.$inferSelect;
export type RepeatingLine = { description: string; amountCents: number };

const GONE = "That repeating bill isn't there any more.";

/** Every month needs only a day. The others also need to know which week, quarter or time of the year. */
export type Rhythm =
  | { every: "month"; dayOfMonth: number }
  /** The next bill's own date. The ones after it follow from that. */
  | { every: Exclude<Every, "month">; nextOn: string };

export type RepeatingInput = {
  /** Null for a new one. */
  id: string | null;
  clientId: string;
  lines: RepeatingLine[];
  /** The client's hours from before the day it is due go on it too. */
  withHours: boolean;
  /** The last day a bill may fall on. Null goes on until it is ended. */
  endsOn: string | null;
  rhythm: Rhythm;
};

export type RepeatingRow = Pick<Bill, "id" | "clientId" | "every" | "nextOn" | "endsOn" | "withHours"> & {
  clientName: string;
  color: string;
  lines: RepeatingLine[];
  amountCents: number;
  standing: "running" | "paused" | "ended";
};

const hasEnded = ({ nextOn, endsOn }: Pick<Bill, "nextOn" | "endsOn">) => endsOn !== null && nextOn > endsOn;

export async function listRepeating(tx: Tx): Promise<RepeatingRow[]> {
  const rows = await tx
    .select({ bill: repeatingBills, clientName: clients.name, color: clients.color })
    .from(repeatingBills)
    .innerJoin(clients, eq(clients.id, repeatingBills.clientId))
    .orderBy(asc(clients.name), asc(repeatingBills.createdAt));
  const lines = await tx.select().from(repeatingLines).orderBy(asc(repeatingLines.position));
  return rows.map(({ bill: { pausedAt, createdAt: _, ...bill }, ...client }) => {
    const own = lines.filter((line) => line.billId === bill.id);
    return {
      ...bill,
      ...client,
      lines: own.map(({ description, amountCents }) => ({ description, amountCents })),
      amountCents: own.reduce((sum, line) => sum + line.amountCents, 0),
      standing: hasEnded(bill) ? "ended" : pausedAt ? "paused" : "running",
    };
  });
}

/** When a bill is next due. `old` is how it was before, unless it had ended and its next day went by. */
function nextDue(rhythm: Rhythm, today: string, old: Bill | null): string {
  if (rhythm.every === "month") {
    const { every, dayOfMonth } = rhythm;
    // The month it is next due in stays, so changing the day neither skips a month nor bills one twice.
    if (old?.every === "month") return onDayOf(old.nextOn, dayOfMonth);
    // A quarter or a year that was billed already runs until the old next day, so the months start there.
    const from = old && old.nextOn > today ? old.nextOn : today;
    return onOrAfter(onDayOf(from, dayOfMonth), every, from);
  }
  const { every, nextOn } = rhythm;
  const kept = old?.every === every && old.nextOn === nextOn;
  if (nextOn < today && !kept) throw new Refusal("Choose today or a later day for the next bill.");
  if (every !== "week" && Number(nextOn.slice(8)) > LAST_DAY) {
    throw new Refusal("Choose a day from 1 to 28, so every month has it.");
  }
  return nextOn;
}

export async function saveRepeating(tx: Tx, me: Me, input: RepeatingInput, now: Date): Promise<string> {
  const { id, clientId, lines, withHours, endsOn, rhythm } = input;
  if (!lines.length && !withHours) throw new Refusal("Add a line, or choose to bill their hours.");
  const old = id ? await billOf(tx, id) : null;
  const today = localDate(now, me.timezone);
  const isOver = old !== null && hasEnded(old) && old.nextOn <= today;
  const nextOn = nextDue(rhythm, today, isOver ? null : old);
  if (endsOn && endsOn < nextOn) {
    throw new Refusal("The last day is before the next bill. Choose a later one, or leave it empty.");
  }
  const bill = { clientId, every: rhythm.every, nextOn, endsOn, withHours };
  const saved = await (id
    ? tx.update(repeatingBills).set(bill).where(eq(repeatingBills.id, id)).returning({ id: repeatingBills.id })
    : tx
        .insert(repeatingBills)
        .values({ ...bill, createdAt: now })
        .returning({ id: repeatingBills.id }));
  const billId = saved[0]?.id;
  if (!billId) throw new Error("The repeating bill was not saved");
  await tx.delete(repeatingLines).where(eq(repeatingLines.billId, billId));
  for (const [position, line] of lines.entries()) await tx.insert(repeatingLines).values({ billId, position, ...line });
  return billId;
}

async function billOf(tx: Tx, id: string): Promise<Bill> {
  const [bill] = await tx.select().from(repeatingBills).where(eq(repeatingBills.id, id));
  if (!bill) throw new Refusal(GONE);
  return bill;
}

export async function pauseRepeating(tx: Tx, id: string, now: Date): Promise<void> {
  const { pausedAt } = await billOf(tx, id);
  if (pausedAt) return;
  await tx.update(repeatingBills).set({ pausedAt: now }).where(eq(repeatingBills.id, id));
}

/** What came due while it was paused is not billed. It goes on from the next one. */
export async function resumeRepeating(tx: Tx, me: Me, id: string, now: Date): Promise<void> {
  const { pausedAt, nextOn, every } = await billOf(tx, id);
  if (!pausedAt) return;
  await tx
    .update(repeatingBills)
    .set({ pausedAt: null, nextOn: onOrAfter(nextOn, every, localDate(now, me.timezone)) })
    .where(eq(repeatingBills.id, id));
}

/** Drafts and invoices it made stay. */
export async function endRepeating(tx: Tx, id: string): Promise<void> {
  const ended = await tx.delete(repeatingBills).where(eq(repeatingBills.id, id)).returning({ id: repeatingBills.id });
  if (!ended.length) throw new Refusal(GONE);
}

/**
 * Puts every bill that has come due on its client's draft, once for each time, also for the times that went
 * by while the app was closed. A bill whose client has a draft in another currency stays due until that draft
 * is gone. Returns how many times something was put on a draft.
 */
export async function billWhatIsDue(tx: Tx, me: Me, now: Date): Promise<number> {
  const today = localDate(now, me.timezone);
  const due = await tx
    .select()
    .from(repeatingBills)
    .where(
      and(
        isNull(repeatingBills.pausedAt),
        lte(repeatingBills.nextOn, today),
        or(isNull(repeatingBills.endsOn), lte(repeatingBills.nextOn, repeatingBills.endsOn)),
      ),
    )
    .orderBy(asc(repeatingBills.createdAt));
  const held = await draftsInOtherMoney(tx, me);
  let made = 0;
  for (const bill of due.filter(({ clientId }) => !held.has(clientId))) {
    let { nextOn } = bill;
    for (; nextOn <= today && !hasEnded({ ...bill, nextOn }); nextOn = nextAfter(nextOn, bill.every)) {
      if (await billOnce(tx, me, bill, nextOn, now)) made += 1;
    }
    await tx.update(repeatingBills).set({ nextOn }).where(eq(repeatingBills.id, bill.id));
  }
  return made;
}

/** One time a bill was due. The database keeps each time once, so the same one again does nothing. */
async function billOnce(tx: Tx, me: Me, bill: Bill, dueOn: string, now: Date): Promise<boolean> {
  const [run] = await tx
    .insert(repeatingRuns)
    .values({ billId: bill.id, dueOn, createdAt: now })
    .onConflictDoNothing()
    .returning({ id: repeatingRuns.id });
  if (!run) return false;
  const fixed = await tx
    .select({ description: repeatingLines.description, amountCents: repeatingLines.amountCents })
    .from(repeatingLines)
    .where(eq(repeatingLines.billId, bill.id))
    .orderBy(asc(repeatingLines.position));
  const lines = [
    ...fixed.map((line) => ({
      ...line,
      description: `${line.description}, ${covers(dueOn, bill.every)}`,
      repeatingRunId: run.id,
    })),
    ...(bill.withHours ? await hourLines(tx, bill.clientId, dueOn) : []),
  ];
  if (!lines.length) return false;
  const invoiceId = await addToDraft(tx, me, bill.clientId, [...(await canceledRepeats(tx, bill.clientId)), ...lines]);
  await tx.update(repeatingRuns).set({ invoiceId }).where(eq(repeatingRuns.id, run.id));
  return true;
}

export type MadeDraft = { id: string; clientName: string; totalCents: number; currency: string };

/** Drafts a repeating bill was put on and that are still waiting to be looked at and sent. */
export async function draftsMade(tx: Tx): Promise<MadeDraft[]> {
  const made = tx.select({ id: repeatingRuns.invoiceId }).from(repeatingRuns);
  return tx
    .select({
      id: invoices.id,
      clientName: clients.name,
      totalCents: invoiceTotals.totalCents,
      currency: invoices.currency,
    })
    .from(invoices)
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .innerJoin(invoiceTotals, eq(invoiceTotals.invoiceId, invoices.id))
    .where(and(isNull(invoices.issuedAt), inArray(invoices.id, made)))
    .orderBy(desc(invoices.createdAt), asc(clients.name));
}
