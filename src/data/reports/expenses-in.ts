import { and, asc, between, eq, type SQL } from "drizzle-orm";
import type { Period } from "@/domain/period";
import type { Tx } from "../db";
import { clients, expenseLines, expenses, projects } from "../schema";
import { canBillExpense } from "../unbilled";

export type Spent = {
  id: string;
  date: string;
  /** As an invoice says it. */
  description: string;
  costCents: number;
  /** What the client pays back, with the percentage on top. */
  chargeCents: number;
  /** The client pays it back, and it is on no invoice with a number. */
  open: boolean;
  client: { id: string; name: string; color: string } | null;
  project: { id: string; name: string } | null;
};

/** The expenses of some days, or of all time, in the order they were made. */
export async function expensesIn(tx: Tx, period: Period | null, which?: SQL): Promise<Spent[]> {
  return tx
    .select({
      id: expenses.id,
      date: expenses.spentOn,
      description: expenseLines.description,
      costCents: expenses.amountCents,
      chargeCents: expenseLines.chargeCents,
      open: canBillExpense.mapWith(Boolean),
      client: { id: clients.id, name: clients.name, color: clients.color },
      project: { id: projects.id, name: projects.name },
    })
    .from(expenses)
    .innerJoin(expenseLines, eq(expenseLines.expenseId, expenses.id))
    .leftJoin(clients, eq(clients.id, expenses.clientId))
    .leftJoin(projects, eq(projects.id, expenses.projectId))
    .where(and(period ? between(expenses.spentOn, period.from, period.to) : undefined, which))
    .orderBy(asc(expenses.spentOn), asc(expenses.createdAt), asc(expenses.id));
}

/** What clients still have to be billed for. */
export const openExpenses = (tx: Tx, period: Period | null, which?: SQL): Promise<Spent[]> =>
  expensesIn(tx, period, and(canBillExpense, which));
