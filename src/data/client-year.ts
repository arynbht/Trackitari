import { and, eq, gte, isNotNull, sql } from "drizzle-orm";
import { firstMonth, type MonthWork, type TimeState } from "@/domain/client-sky";
import type { Tx } from "./db";
import { business, projects, timeEntries } from "./schema";
import { canBill, entryCents, isBilled } from "./unbilled";

const earned = sql<number>`coalesce(sum(${entryCents}) filter (where ${timeEntries.billable}), 0)`;

/** A client's last twelve months of finished time, by what became of it. */
export async function monthsOf(tx: Tx, clientId: string, today: string): Promise<MonthWork[]> {
  const month = sql<string>`substr(${timeEntries.workDate}, 1, 7)`;
  // Billed time is on one invoice that counts, and only such an invoice can have nothing left to pay.
  // What was billed before it was imported isn't owed here.
  const paidFor = sql`(${timeEntries.billedElsewhere} or ${timeEntries.id} in (select l.time_entry_id from invoice_lines l
    join invoice_totals t on t.invoice_id = l.invoice_id where t.balance_cents <= 0))`;
  const state = sql<TimeState>`case when not ${timeEntries.billable} then 'free' when ${isBilled} and ${paidFor} then 'paid'
    when ${isBilled} then 'sent' when ${canBill} then 'open' else 'free' end`;
  const rateCents = sql<number>`case when ${timeEntries.billable} then ${timeEntries.rateCents} else 0 end`;
  return tx
    .select({ month, state, rateCents, minutes: sql<number>`sum(${timeEntries.minutes})`, cents: earned })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .where(
      and(
        eq(projects.clientId, clientId),
        isNotNull(timeEntries.minutes),
        gte(timeEntries.workDate, `${firstMonth(today)}-01`),
      ),
    )
    .groupBy(month, state, rateCents);
}

export type YearFacts = { minutes: number; earnedCents: number };

/** This calendar year with one client. */
export async function yearOf(tx: Tx, clientId: string, today: string): Promise<YearFacts> {
  const [year] = await tx
    .select({ minutes: sql<number>`coalesce(sum(${timeEntries.minutes}), 0)`, earnedCents: earned })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .where(and(eq(projects.clientId, clientId), gte(timeEntries.workDate, `${today.slice(0, 4)}-01-01`)));
  return year ?? { minutes: 0, earnedCents: 0 };
}

/** What a client gets when nothing else was agreed with them. */
export type Usual = Pick<typeof business.$inferSelect, "rateCents" | "paymentTermsDays" | "roundMinutes">;

export async function usualTerms(tx: Tx): Promise<Usual> {
  const { rateCents, paymentTermsDays, roundMinutes } = business;
  const [usual] = await tx.select({ rateCents, paymentTermsDays, roundMinutes }).from(business);
  return usual ?? { rateCents: null, paymentTermsDays: 30, roundMinutes: null };
}
