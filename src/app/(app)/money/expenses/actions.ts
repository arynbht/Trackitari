"use server";

import { z } from "zod";
import { parseMoney } from "@/domain/money";
import { parseMileRate, parseMiles } from "@/domain/mileage";
import { memberAction } from "@/server/action";
import * as expenses from "@/server/expenses";
import * as receipts from "@/server/receipts";

/** Text that has to be read as a number. */
const read = (parse: (text: string) => number | null, message: string) =>
  z.string().transform((text, context) => {
    const value = parse(text);
    if (value) return value;
    context.addIssue({ code: "custom", message });
    return z.NEVER;
  });

const upload = z.instanceof(File, { error: "Choose a photo or a PDF." });

const expense = z.object({
  id: z.uuid().nullable(),
  projectId: z.uuid("Choose a client."),
  day: z.iso.date("Choose the day you spent it."),
  /** What was spent. Miles are sent instead of it. */
  amount: read(parseMoney, "Enter what you spent, such as 45 or 12.50.").optional(),
  miles: read(parseMiles, "Enter the miles, such as 12 or 12.4.").optional(),
  /** Only asked for when the workspace has no rate. */
  mileRate: read(parseMileRate, "Enter what a mile is paid at, such as 0.70.").optional(),
  description: z
    .string()
    .trim()
    .min(1, "Say what it was for.")
    .max(500, "That is too long. Keep it under 500 characters."),
  billable: z.boolean(),
  receipt: upload.optional(),
  /** A receipt that was waiting to be made into this expense. */
  receiptId: z.uuid().optional(),
});

export const saveExpense = memberAction(
  expense,
  async (tx, member, { amount, miles, mileRate, receipt, receiptId, ...input }) => {
    const driven = miles ? { tenths: miles, rateTenths: mileRate ?? null } : undefined;
    const id = await expenses.saveExpense(tx, member, { ...input, amountCents: amount, miles: driven });
    if (receipt) await receipts.putReceipt(tx, member, id, { upload: receipt });
    else if (receiptId) await receipts.putReceipt(tx, member, id, { fileId: receiptId });
    return id;
  },
);

export const putReceipt = memberAction(
  z.object({ expenseId: z.uuid(), receipt: upload }),
  (tx, member, { expenseId, receipt }) => receipts.putReceipt(tx, member, expenseId, { upload: receipt }),
);

export const deleteReceipt = memberAction(z.uuid(), (tx, member, id) => receipts.deleteWaiting(tx, member, id));

export const deleteExpense = memberAction(z.uuid(), (tx, member, id) => expenses.deleteExpense(tx, member, id));
