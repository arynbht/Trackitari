/** The tax of an estimate, carried into the invoice made from it. */
import { and, asc, eq, sql } from "drizzle-orm";
import type { Tx } from "./db";
import { Refusal } from "./refusal";
import { estimates, invoiceLines, invoices } from "./schema";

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

/** The accepted estimates whose project has its price, hours or fixed amounts on an invoice. */
export const estimatesOn = (tx: Tx, invoiceId: string) =>
  tx
    .select()
    .from(estimates)
    .where(
      sql`${estimates.projectId} in (
        select coalesce(l.price_of, t.project_id, e.project_id) from invoice_lines l
        left join time_entries t on t.id = l.time_entry_id
        left join estimate_lines el on el.id = l.estimate_line_id
        left join estimates e on e.id = el.estimate_id
        where l.invoice_id = ${invoiceId})`,
    )
    .orderBy(asc(estimates.number));

/** The first work on a draft brings the tax it was agreed with. Later the person has seen the draft, and decides. */
export async function bringTax(tx: Tx, invoiceId: string): Promise<void> {
  const taxes = new Set((await estimatesOn(tx, invoiceId)).map((one) => one.taxBasisPoints).filter(Boolean));
  const [taxBasisPoints] = taxes;
  // Two different ones can't both be on it, so the person chooses.
  if (taxes.size !== 1) return;
  await tx
    .update(invoices)
    .set({ taxBasisPoints })
    .where(and(eq(invoices.id, invoiceId), eq(invoices.taxBasisPoints, 0)));
}

/** An estimate with work on this draft that was agreed with another tax than the draft has. */
export async function taxNotOn(tx: Tx, draftId: string): Promise<Estimated | null> {
  const [draft] = await tx.select({ has: invoices.taxBasisPoints }).from(invoices).where(eq(invoices.id, draftId));
  const missing = (await estimatesOn(tx, draftId)).find(
    ({ taxBasisPoints }) => taxBasisPoints && taxBasisPoints !== draft?.has,
  );
  return missing ? { number: missing.number, taxBasisPoints: missing.taxBasisPoints } : null;
}
