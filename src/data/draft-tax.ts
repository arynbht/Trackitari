/** The tax of an estimate, carried into the invoice made from it. */
import { and, eq, gt, or } from "drizzle-orm";
import type { Tx } from "./db";
import { Refusal } from "./refusal";
import { estimateLines, estimates, invoiceLines, invoices, timeEntries } from "./schema";

export type Estimated = Pick<typeof estimates.$inferSelect, "number" | "taxBasisPoints">;

/** Gives a draft the tax of the estimate it bills. One that has other work on it is taxed as a whole, so the person decides. */
export async function taxAs(tx: Tx, invoiceId: string, { number, taxBasisPoints }: Estimated): Promise<void> {
  const [draft] = await tx
    .select({ taxBasisPoints: invoices.taxBasisPoints })
    .from(invoices)
    .where(eq(invoices.id, invoiceId));
  if (!taxBasisPoints || !draft || draft.taxBasisPoints === taxBasisPoints) return;
  if (await tx.$count(invoiceLines, eq(invoiceLines.invoiceId, invoiceId))) {
    const has = draft.taxBasisPoints ? `tax at ${draft.taxBasisPoints / 100}%` : "no tax";
    throw new Refusal(
      `Estimate ${number} has tax at ${taxBasisPoints / 100}%, and the draft for this client has ${has}. Change the tax on that draft, or send it first.`,
    );
  }
  await tx.update(invoices).set({ taxBasisPoints }).where(eq(invoices.id, invoiceId));
}

/** Work agreed in an estimate with tax brings that tax along, unless the draft has one already. */
export async function bringTax(tx: Tx, invoiceId: string, after: number): Promise<void> {
  const [draft] = await tx
    .select({ taxBasisPoints: invoices.taxBasisPoints })
    .from(invoices)
    .where(eq(invoices.id, invoiceId));
  if (draft?.taxBasisPoints !== 0) return;
  const agreed = await tx
    .selectDistinct({ taxBasisPoints: estimates.taxBasisPoints })
    .from(invoiceLines)
    .leftJoin(timeEntries, eq(timeEntries.id, invoiceLines.timeEntryId))
    .leftJoin(estimateLines, eq(estimateLines.id, invoiceLines.estimateLineId))
    .innerJoin(
      estimates,
      or(eq(estimates.projectId, timeEntries.projectId), eq(estimates.id, estimateLines.estimateId)),
    )
    .where(
      and(eq(invoiceLines.invoiceId, invoiceId), gt(invoiceLines.position, after), gt(estimates.taxBasisPoints, 0)),
    );
  const [tax] = agreed;
  // Two different ones can't both be on it, so the person chooses.
  if (tax && agreed.length === 1) await tx.update(invoices).set(tax).where(eq(invoices.id, invoiceId));
}
