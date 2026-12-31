import "server-only";
import { and, desc, eq, isNull } from "drizzle-orm";
import type { Db } from "@/db/client";
import { billedExpenses, clients, expenses, files, invoices, projects, workspaces } from "@/db/schema";
import { mileageAmount } from "@/domain/mileage";
import { localDate } from "@/domain/time";
import { Refusal } from "./action";
import { now } from "./clock";
import { deleteFile } from "./files";
import type { Member } from "./member";

const GONE = "That expense isn't there any more. Reload the page.";

export type ExpenseInput = {
  /** Null adds a new one. */
  id: string | null;
  projectId: string;
  day: string;
  description: string;
  amountCents?: number;
  /** Miles that were driven, instead of an amount. The amount follows from the rate. */
  miles?: { tenths: number; rateTenths: number | null };
  billable: boolean;
};

export type ExpenseRow = Awaited<ReturnType<typeof listExpenses>>[number];

/** The workspace's expenses, newest first, each with the live invoice it is on, if any. */
export async function listExpenses(tx: Db, member: Member) {
  const rows = await tx
    .select({
      id: expenses.id,
      day: expenses.spentOn,
      description: expenses.description,
      amountCents: expenses.amountCents,
      billable: expenses.billable,
      milesTenths: expenses.milesTenths,
      mileRateTenths: expenses.mileRateTenths,
      receiptId: files.id,
      receiptName: files.name,
      projectId: projects.id,
      projectName: projects.name,
      clientName: clients.name,
      color: clients.color,
      invoiceId: invoices.id,
      invoiceNumber: invoices.number,
    })
    .from(expenses)
    .innerJoin(projects, eq(projects.id, expenses.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(billedExpenses, and(eq(billedExpenses.expenseId, expenses.id), isNull(billedExpenses.releasedAt)))
    .leftJoin(invoices, eq(invoices.id, billedExpenses.invoiceId))
    .leftJoin(files, eq(files.id, expenses.receiptId))
    .where(eq(expenses.workspaceId, member.workspaceId))
    .orderBy(desc(expenses.spentOn), desc(expenses.createdAt), desc(expenses.id));
  return rows.map(({ invoiceId, invoiceNumber, receiptId, receiptName, ...expense }) => ({
    ...expense,
    receipt: receiptId === null ? null : { id: receiptId, name: receiptName ?? "" },
    invoice: invoiceId === null ? null : { id: invoiceId, number: invoiceNumber },
  }));
}

/** Only they can see what an expense is billed on, so only they can be kept from changing it. */
function refuseUnlessManager(member: Member) {
  if (!member.canManage) throw new Refusal("Only owners and managers can record expenses.");
}

/** Every invoice that has ever billed this expense, void ones included. */
function billingsOf(tx: Db, expenseId: string) {
  return tx
    .select({ number: invoices.number, clientName: clients.name, releasedAt: billedExpenses.releasedAt })
    .from(billedExpenses)
    .innerJoin(invoices, eq(invoices.id, billedExpenses.invoiceId))
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .where(eq(billedExpenses.expenseId, expenseId));
}

/**
 * Holds the expense, so a draft made at the same moment waits, and refuses one that is on an
 * invoice. Returns the void invoices that billed it before.
 */
async function holdUnbilled(tx: Db, member: Member, id: string, change: "changed" | "deleted") {
  const [held] = await tx
    .select({ id: expenses.id })
    .from(expenses)
    .where(and(eq(expenses.id, id), eq(expenses.workspaceId, member.workspaceId)))
    .for("update");
  if (!held) throw new Refusal(GONE);
  const billings = await billingsOf(tx, id);
  const live = billings.find((billing) => billing.releasedAt === null);
  if (live) {
    const name = live.number ?? `the draft invoice for ${live.clientName}`;
    const way = live.number ? "Void that invoice first." : "Take it off the draft first.";
    throw new Refusal(`This expense is on ${name}, so it can't be ${change}. ${way}`);
  }
  return billings;
}

/** What the workspace pays for a mile, or null when nobody has set it. */
export async function mileRateOf(tx: Db, member: Member): Promise<number | null> {
  const [found] = await tx
    .select({ rate: workspaces.mileRateTenths })
    .from(workspaces)
    .where(eq(workspaces.id, member.workspaceId));
  return found?.rate ?? null;
}

/**
 * Miles at the workspace's rate. Without one, at the rate that was typed. An expense that has a rate
 * keeps it, because a rate that changes next year doesn't change what was driven this year.
 */
async function costOf(tx: Db, member: Member, { id, amountCents: spent, miles }: ExpenseInput) {
  if (!miles) {
    if (!spent) throw new Refusal("Enter what you spent, such as 45 or 12.50.");
    return { amountCents: spent, milesTenths: null, mileRateTenths: null };
  }
  const [before] = id
    ? await tx.select({ rate: expenses.mileRateTenths }).from(expenses).where(eq(expenses.id, id))
    : [];
  const mileRateTenths = before?.rate ?? (await mileRateOf(tx, member)) ?? miles.rateTenths;
  if (!mileRateTenths) throw new Refusal("Enter what a mile is paid at, such as 0.70.");
  const amountCents = mileageAmount(miles.tenths, mileRateTenths);
  if (!amountCents) throw new Refusal("Those miles come to nothing. Check the miles and the rate.");
  return { amountCents, milesTenths: miles.tenths, mileRateTenths };
}

/** Adds an expense, or changes one. Returns its id. */
export async function saveExpense(tx: Db, member: Member, input: ExpenseInput): Promise<string> {
  refuseUnlessManager(member);
  if (input.day > localDate(now(), member.timezone)) {
    throw new Refusal("That day hasn't come yet. Choose today or an earlier day.");
  }
  const { id, day, projectId, description, billable } = input;
  if (id) await holdUnbilled(tx, member, id, "changed");
  const values = { projectId, description, billable, spentOn: day, ...(await costOf(tx, member, input)) };
  if (id) {
    await tx.update(expenses).set(values).where(eq(expenses.id, id));
    return id;
  }
  const [made] = await tx
    .insert(expenses)
    .values({ ...values, workspaceId: member.workspaceId, userId: member.userId })
    .returning({ id: expenses.id });
  if (!made) throw new Error("The expense was not saved");
  return made.id;
}

export async function deleteExpense(tx: Db, member: Member, id: string): Promise<void> {
  refuseUnlessManager(member);
  const [voided] = await holdUnbilled(tx, member, id, "deleted");
  if (voided) {
    throw new Refusal(
      `This expense was on ${voided.number}, which is void, so it stays on record. You can mark it not billable.`,
    );
  }
  const [gone] = await tx.delete(expenses).where(eq(expenses.id, id)).returning({ receiptId: expenses.receiptId });
  // Otherwise it would come back as one that waits for an expense.
  if (gone?.receiptId) await deleteFile(tx, member, gone.receiptId);
}
