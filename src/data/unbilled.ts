import { and, eq, sql } from "drizzle-orm";
import type { Tx } from "./db";
import { clients, expenseLines, expenses, projects, repeatsToBill, timeEntries } from "./schema";

export type Unbilled = {
  clientId: string;
  clientName: string;
  color: string;
  minutes: number;
  /** How many expenses the client still has to pay back. */
  expenses: number;
  /** How many times a repeating bill was due whose invoice was canceled. */
  repeats: number;
  /** What all of it comes to. */
  cents: number;
};

type Part = Pick<Unbilled, "clientId" | "clientName" | "color" | "cents"> & Partial<Unbilled>;

/** What one entry comes to. `hourlyAmount` does the same sum. */
export const entryCents = sql<number>`cast(round(${timeEntries.chargeMinutes} * ${timeEntries.rateCents} / 60.0) as integer)`;

/** On an invoice that has its number and wasn't canceled, or billed before it was imported. Such time can't change. */
export const isBilled =
  sql<boolean>`(${timeEntries.billedElsewhere} or ${timeEntries.id} in (select time_entry_id from billed_time))`.mapWith(
    Boolean,
  );

/** Finished hours a client still has to be billed for. Hours behind a fixed price never are. */
export const canBill = sql`(${timeEntries.billable} and ${projects.fixedCents} is null and ${timeEntries.minutes} is not null and not ${isBilled})`;

/** An expense the client pays back that is on no invoice with a number. */
export const canBillExpense = sql`(${expenses.billable} and ${expenses.id} not in (select expense_id from billed_expenses))`;

/** What hasn't been billed, by client, the largest first. */
export async function unbilledByClient(tx: Tx): Promise<Unbilled[]> {
  const parts = [...(await unbilledHours(tx)), ...(await unbilledExpenses(tx)), ...(await unbilledRepeats(tx))];
  const rows = new Map<string, Unbilled>();
  for (const { clientId, clientName, color, minutes = 0, expenses = 0, repeats = 0, cents } of parts) {
    const row = rows.get(clientId) ?? { clientId, clientName, color, minutes: 0, expenses: 0, repeats: 0, cents: 0 };
    row.minutes += minutes;
    row.expenses += expenses;
    row.repeats += repeats;
    row.cents += cents;
    rows.set(clientId, row);
  }
  return [...rows.values()].sort((a, b) => b.cents - a.cents || a.clientName.localeCompare(b.clientName));
}

const client = { clientId: clients.id, clientName: clients.name, color: clients.color };

async function unbilledHours(tx: Tx): Promise<Part[]> {
  return tx
    .select({
      ...client,
      minutes: sql<number>`sum(${timeEntries.minutes})`,
      cents: sql<number>`sum(${entryCents})`,
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .where(canBill)
    .groupBy(clients.id);
}

async function unbilledExpenses(tx: Tx): Promise<Part[]> {
  return tx
    .select({ ...client, expenses: sql<number>`count(*)`, cents: sql<number>`sum(${expenseLines.chargeCents})` })
    .from(expenses)
    .innerJoin(expenseLines, eq(expenseLines.expenseId, expenses.id))
    .innerJoin(clients, eq(clients.id, expenses.clientId))
    .where(canBillExpense)
    .groupBy(clients.id);
}

async function unbilledRepeats(tx: Tx): Promise<Part[]> {
  return tx
    .select({
      ...client,
      repeats: sql<number>`count(distinct ${repeatsToBill.runId})`,
      cents: sql<number>`sum(${repeatsToBill.amountCents})`,
    })
    .from(repeatsToBill)
    .innerJoin(clients, eq(clients.id, repeatsToBill.clientId))
    .groupBy(clients.id);
}

/** What is still to be paid back for each project, of one client or of all. */
export async function unbilledExpensesByProject(tx: Tx, clientId?: string): Promise<Map<string, number>> {
  const rows = await tx
    .select({ projectId: expenses.projectId, cents: sql<number>`sum(${expenseLines.chargeCents})` })
    .from(expenses)
    .innerJoin(expenseLines, eq(expenseLines.expenseId, expenses.id))
    .where(and(clientId ? eq(expenses.clientId, clientId) : undefined, canBillExpense))
    .groupBy(expenses.projectId);
  return new Map(rows.flatMap(({ projectId, cents }) => (projectId ? [[projectId, cents] as const] : [])));
}
