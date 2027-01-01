/** A discount is never more than the lines of its draft add up to. */
import { eq } from "drizzle-orm";
import type { Tx } from "./db";
import { Refusal } from "./refusal";
import { invoices, invoiceTotals } from "./schema";

/** A change that leaves less than the discount is refused. The database would lower the discount without a word. */
export async function keepingDiscount<T>(tx: Tx, invoiceId: string, change: () => Promise<T>): Promise<T> {
  const [draft] = await tx.select({ cents: invoices.discountCents }).from(invoices).where(eq(invoices.id, invoiceId));
  const changed = await change();
  const why = "The discount would be more than the lines left add up to. Lower the discount first.";
  await refuseTooLargeDiscount(tx, invoiceId, draft?.cents ?? 0, why);
  return changed;
}

export async function refuseTooLargeDiscount(tx: Tx, invoiceId: string, discountCents: number, why: string) {
  const [totals] = await tx
    .select({ subtotalCents: invoiceTotals.subtotalCents })
    .from(invoiceTotals)
    .where(eq(invoiceTotals.invoiceId, invoiceId));
  // Lines of less than nothing leave no room for a discount, and none is fine.
  if (totals && discountCents > Math.max(0, totals.subtotalCents)) throw new Refusal(why);
}
