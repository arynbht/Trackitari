import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { atWork, ME, only, toldWhy } from "@test/at-work";
import { draftInvoice, removeLine, saveLine, updateDraft } from "./drafts";
import { invoiceLines, invoices, invoiceTotals, timeEntries } from "./schema";

/** An hour at $100 and a line of $50, less $120. */
async function discounted() {
  const work = await atWork();
  const { run, clientId, log } = work;
  const entry = await log(1);
  const id = await run((tx) => draftInvoice(tx, ME, clientId));
  const lineId = await run((tx) => saveLine(tx, id, { description: "Extra", amountCents: 5_000 }));
  await run((tx) => updateDraft(tx, id, { termsDays: 30, discountCents: 12_000, taxBasisPoints: 0, note: "" }));
  const state = () =>
    run(async (tx) => ({
      discount: only(await tx.select().from(invoices)).discountCents,
      total: only(await tx.select().from(invoiceTotals)).totalCents,
      lines: await tx.$count(invoiceLines),
    }));
  return { ...work, id, lineId, entry, state };
}

it("a line can't come off a draft, or shrink, when the discount is more than what is left", async () => {
  const { run, id, lineId, state } = await discounted();
  const why = "The discount would be more than the lines left add up to. Lower the discount first.";
  expect(await toldWhy(run((tx) => removeLine(tx, id, lineId)))).toBe(why);
  const less = { id: lineId, description: "Extra", amountCents: 1_000 };
  expect(await toldWhy(run((tx) => saveLine(tx, id, less)))).toBe(why);
  const off = { description: "Paid in cash", amountCents: -4_000 };
  expect(await toldWhy(run((tx) => saveLine(tx, id, off)))).toBe(why);
  expect(await state()).toEqual({ discount: 12_000, total: 3_000, lines: 2 });
  await run((tx) => saveLine(tx, id, { ...less, amountCents: 2_000 }));
  expect(await state()).toMatchObject({ total: 0 });
});

it("the discount goes down with time that is changed or deleted, so a draft never goes below zero", async () => {
  const { run, entry, state } = await discounted();
  await run((tx) => tx.update(timeEntries).set({ minutes: 30 }).where(eq(timeEntries.id, entry.id)));
  expect(await state()).toEqual({ discount: 10_000, total: 0, lines: 2 });
  await run((tx) => tx.delete(timeEntries).where(eq(timeEntries.id, entry.id)));
  expect(await state()).toEqual({ discount: 5_000, total: 0, lines: 1 });
});
