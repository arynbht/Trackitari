/** What an estimate billed ahead, and the line that takes it off again, so nobody pays it twice. */
import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { Tx } from "./db";
import type { Me } from "./me";
import { Refusal } from "./refusal";
import { estimates, invoiceLines, invoices, invoiceTotals } from "./schema";

/** A line an estimate put on an invoice. The number is null while that is a draft. */
export type BilledLine = {
  cents: number;
  invoiceId: string;
  printedNumber: string | null;
  /** How much of its invoice credits have taken off. */
  credited: "none" | "part" | "all";
};

/** Null too when its invoice was canceled: then it bills nothing, and can be billed again. */
export async function billedLine(tx: Tx, lineId: string | null): Promise<BilledLine | null> {
  if (!lineId) return null;
  const [found] = await tx
    .select({
      cents: invoiceLines.amountCents,
      invoiceId: invoices.id,
      printedNumber: invoices.printedNumber,
      totalCents: invoiceTotals.totalCents,
      creditedCents: invoiceTotals.creditedCents,
    })
    .from(invoiceLines)
    .innerJoin(invoices, and(eq(invoices.id, invoiceLines.invoiceId), isNull(invoices.voidedAt)))
    .innerJoin(invoiceTotals, eq(invoiceTotals.invoiceId, invoices.id))
    .where(eq(invoiceLines.id, lineId));
  if (!found) return null;
  const { totalCents, creditedCents, ...line } = found;
  return { ...line, credited: !creditedCents ? "none" : creditedCents < totalCents ? "part" : "all" };
}

export function lineTakingOff({ cents, printedNumber, credited }: BilledLine) {
  if (printedNumber === null) throw new Refusal("Save the deposit's invoice as a PDF first, so it has a number.");
  if (credited === "all")
    throw new Refusal(`Invoice ${printedNumber} is credited in full, so nothing is left to take off.`);
  if (credited === "part") {
    throw new Refusal(
      `Invoice ${printedNumber} has a credit on it. Take off what is left of the deposit with a line you add to the draft yourself.`,
    );
  }
  return { description: `Deposit already billed, invoice ${printedNumber}`, amountCents: -cents };
}

/** An estimate says what was agreed in one currency, and a price or a rate is always in the person's own. */
export function refuseOtherMoney(me: Me, { currency }: { currency: string }): void {
  if (currency === me.currency) return;
  throw new Refusal(
    `The estimate is in ${currency}, and you bill in ${me.currency} now. Set your currency back to ${currency} in Settings first.`,
  );
}

/** The line that has to go with a project's price. Null when no deposit is left that the app can take off. */
export async function depositToTakeOff(tx: Tx, me: Me, projectId: string) {
  const [estimate] = await tx.select().from(estimates).where(eq(estimates.projectId, projectId));
  if (!estimate || (await billedLine(tx, estimate.depositOffLineId))) return null;
  const deposit = await billedLine(tx, estimate.depositLineId);
  if (!deposit || deposit.credited !== "none") return null;
  refuseOtherMoney(me, estimate);
  return { estimateId: estimate.id, line: lineTakingOff(deposit) };
}

/** The deposits on an invoice that another one takes off. The number is null while that is a draft. */
export async function depositsTakenOff(tx: Tx, invoiceId: string): Promise<{ cents: number; by: string | null }[]> {
  const off = alias(invoiceLines, "off_line");
  return tx
    .select({ cents: invoiceLines.amountCents, by: invoices.printedNumber })
    .from(estimates)
    .innerJoin(invoiceLines, eq(invoiceLines.id, estimates.depositLineId))
    .innerJoin(off, eq(off.id, estimates.depositOffLineId))
    .innerJoin(invoices, and(eq(invoices.id, off.invoiceId), isNull(invoices.voidedAt)))
    .where(eq(invoiceLines.invoiceId, invoiceId));
}

/** The number of a deposit's invoice that was credited in part, so a person has to take the rest off this draft. */
export async function depositLeftOn(tx: Tx, draftId: string): Promise<string | null> {
  const prices = tx
    .select({ projectId: invoiceLines.priceOf })
    .from(invoiceLines)
    .where(and(eq(invoiceLines.invoiceId, draftId), isNotNull(invoiceLines.priceOf)));
  const found = await tx.select().from(estimates).where(inArray(estimates.projectId, prices));
  for (const { depositLineId, depositOffLineId } of found) {
    const deposit = await billedLine(tx, depositLineId);
    if (deposit?.credited === "part" && !(await billedLine(tx, depositOffLineId))) return deposit.printedNumber;
  }
  return null;
}
