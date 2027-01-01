import { z } from "zod";
import type { Tx } from "@/data/db";
import { deleteDraft, removeLine, saveLine, updateDraft } from "@/data/drafts";
import { sheetOf } from "@/data/invoice-sheet";
import type { Me } from "@/data/me";
import { parseMoney } from "@/domain/money";
import { localDate } from "@/domain/time";
import { action } from "@/ui/app";

/** What the invoice page needs from the data file. */
export const loadInvoice = (id: string) => async (tx: Tx, me: Me, now: Date) => ({
  sheet: await sheetOf(tx, me, id, now),
  today: localDate(now, me.timezone),
});

/** A minus sign is for money that comes off, such as a deposit already paid. */
function centsOf(typed: string): number | null {
  const text = typed.trim();
  const off = text.startsWith("-");
  const cents = parseMoney(off ? text.slice(1) : text);
  return cents !== null && off ? -cents : cents;
}

const amount = z.string().transform((typed, context) => {
  const cents = centsOf(typed);
  if (cents !== null) return cents;
  context.addIssue({ code: "custom", message: "Enter an amount such as 250 or 99.50." });
  return z.NEVER;
});

const wording = z.string().trim().max(2000, "That wording is too long.");

const newLine = z.object({
  description: wording.min(1, "Say what the new line is for."),
  amount,
});

const lines = z.object({
  invoiceId: z.string(),
  edits: z.array(z.object({ id: z.string(), description: wording, amount: amount.optional() })),
  added: newLine.nullable(),
});

export const saveLines = action(lines, async (tx, _me, { invoiceId, edits, added }) => {
  for (const { id, description, amount: amountCents } of edits) {
    await saveLine(tx, invoiceId, { id, description, amountCents });
  }
  if (added) await saveLine(tx, invoiceId, { description: added.description, amountCents: added.amount });
});

export const takeOff = action(z.object({ invoiceId: z.string(), lineId: z.string() }), (tx, _me, line) =>
  removeLine(tx, line.invoiceId, line.lineId),
);

const days = z
  .string()
  .trim()
  .regex(/^\d{1,3}$/, "Enter the days to pay as a whole number, such as 14.")
  .transform(Number)
  .refine((count) => count <= 365, "The days to pay can be 365 at most.");

const discount = z.string().transform((typed, context) => {
  const cents = typed.trim() ? parseMoney(typed) : 0;
  if (cents !== null) return cents;
  context.addIssue({ code: "custom", message: "Enter the discount as an amount, such as 50." });
  return z.NEVER;
});

const taxPercent = z
  .string()
  .trim()
  .regex(/^(\d{1,3}(\.\d{1,2})?)?$/, "Enter the tax as a percent, such as 8.25.")
  .transform((typed) => Math.round(Number(typed) * 100))
  .refine((points) => points <= 10_000, "The tax can be 100 percent at most.");

const terms = z.object({
  id: z.string(),
  termsDays: days,
  discountCents: discount,
  taxBasisPoints: taxPercent,
  note: z.string().trim().max(2000, "That note is too long."),
});

export const saveTerms = action(terms, (tx, _me, { id, ...draft }) => updateDraft(tx, id, draft));

export const removeDraft = action(z.string(), (tx, _me, id) => deleteDraft(tx, id));
