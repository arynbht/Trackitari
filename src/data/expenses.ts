import { and, asc, between, desc, eq, isNull, min } from "drizzle-orm";
import type { Category } from "@/domain/expense";
import type { DistanceUnit } from "@/domain/drive";
import { localDate } from "@/domain/time";
import type { Tx } from "./db";
import type { Me } from "./me";
import { Refusal } from "./refusal";
import { business, clients, expenseLines, expenses, files, invoiceLines, invoices, projects } from "./schema";

export type ExpenseRow = {
  id: string;
  day: string;
  description: string;
  category: Category;
  amountCents: number;
  /** A drive, with the rate it was priced at. Null for money that was spent. */
  drive: { tenths: number; unit: DistanceUnit; rate: number } | null;
  /** Null for a cost of the person's own. */
  client: { id: string; name: string; color: string } | null;
  project: { id: string; name: string } | null;
  billable: boolean;
  markupBasisPoints: number;
  /** What the client pays back, with the percentage on top. */
  chargeCents: number;
  /** The draft or the numbered invoice it is on. */
  invoice: { id: string; printedNumber: string | null } | null;
  receipt: { id: string; name: string } | null;
};

/** What was spent from one day to another, the newest first. */
export async function listExpenses(tx: Tx, { from, to }: { from: string; to: string }): Promise<ExpenseRow[]> {
  const onInvoice = tx
    .select({ expenseId: invoiceLines.expenseId, id: invoices.id, printedNumber: invoices.printedNumber })
    .from(invoiceLines)
    .innerJoin(invoices, and(eq(invoices.id, invoiceLines.invoiceId), isNull(invoices.voidedAt)))
    .as("on_invoice");
  const rows = await tx
    .select({
      expense: expenses,
      chargeCents: expenseLines.chargeCents,
      client: { id: clients.id, name: clients.name, color: clients.color },
      project: { id: projects.id, name: projects.name },
      invoiceId: onInvoice.id,
      printedNumber: onInvoice.printedNumber,
      receiptId: files.id,
      receiptName: files.name,
    })
    .from(expenses)
    .innerJoin(expenseLines, eq(expenseLines.expenseId, expenses.id))
    .leftJoin(clients, eq(clients.id, expenses.clientId))
    .leftJoin(projects, eq(projects.id, expenses.projectId))
    .leftJoin(onInvoice, eq(onInvoice.expenseId, expenses.id))
    .leftJoin(files, eq(files.expenseId, expenses.id))
    .where(between(expenses.spentOn, from, to))
    .orderBy(desc(expenses.spentOn), desc(expenses.createdAt), desc(expenses.id));
  return rows.map(({ expense, invoiceId, printedNumber, receiptId, receiptName, ...row }) => ({
    id: expense.id,
    day: expense.spentOn,
    description: expense.description,
    category: expense.category,
    amountCents: expense.amountCents,
    drive: driveOf(expense),
    billable: expense.billable,
    markupBasisPoints: expense.markupBasisPoints,
    invoice: invoiceId === null ? null : { id: invoiceId, printedNumber },
    receipt: receiptId === null ? null : { id: receiptId, name: receiptName ?? "" },
    ...row,
  }));
}

function driveOf({ distanceTenths, distanceUnit, distanceRate }: typeof expenses.$inferSelect): ExpenseRow["drive"] {
  if (distanceTenths === null || distanceUnit === null || distanceRate === null) return null;
  return { tenths: distanceTenths, unit: distanceUnit, rate: distanceRate };
}

/** The year of the first expense, or null before there is one. */
export async function firstExpenseYear(tx: Tx): Promise<number | null> {
  const [first] = await tx.select({ day: min(expenses.spentOn) }).from(expenses);
  return first?.day ? Number(first.day.slice(0, 4)) : null;
}

/** What a new drive is priced at. The rate is null until the person sets it. */
export async function drivingTerms(tx: Tx): Promise<{ unit: DistanceUnit; rate: number | null }> {
  const [terms] = await tx.select({ unit: business.distanceUnit, rate: business.distanceRate }).from(business);
  if (!terms) throw new Error("The data file has no business row");
  return terms;
}

/** The clients an expense can be for. Those with an open project are in the list of projects too. */
export async function expenseClients(tx: Tx): Promise<{ id: string; name: string }[]> {
  return tx
    .select({ id: clients.id, name: clients.name })
    .from(clients)
    .where(isNull(clients.archivedAt))
    .orderBy(asc(clients.name));
}

export type ExpenseInput = {
  /** Null adds a new one. */
  id: string | null;
  day: string;
  description: string;
  category: Category;
  clientId: string | null;
  projectId: string | null;
  billable: boolean;
  markupBasisPoints: number;
  /** What was spent, or how far was driven in tenths. The database prices a drive. */
  cost: { amountCents: number } | { distanceTenths: number };
};

/** Adds an expense, or changes one that has no numbered invoice yet. Returns its id. */
export async function saveExpense(tx: Tx, me: Me, input: ExpenseInput, now: Date): Promise<string> {
  const { id, day, cost, clientId, ...rest } = input;
  if (day > localDate(now, me.timezone)) throw new Refusal("That day hasn't come yet. Choose today or an earlier day.");
  const billable = rest.billable && clientId !== null;
  const values = {
    ...rest,
    clientId,
    spentOn: day,
    billable,
    markupBasisPoints: billable ? rest.markupBasisPoints : 0,
    amountCents: 0,
    distanceTenths: null,
    distanceUnit: null,
    distanceRate: null,
    ...cost,
  };
  const [saved] = id
    ? await tx.update(expenses).set(values).where(eq(expenses.id, id)).returning({ id: expenses.id })
    : await tx
        .insert(expenses)
        .values({ ...values, createdAt: now })
        .returning({ id: expenses.id });
  if (!saved) throw new Refusal("That expense isn't there any more.");
  return saved.id;
}

/** Its receipt goes with it. */
export async function deleteExpense(tx: Tx, id: string): Promise<void> {
  const gone = await tx.delete(expenses).where(eq(expenses.id, id)).returning({ id: expenses.id });
  if (!gone.length) throw new Refusal("That expense isn't there any more.");
}
