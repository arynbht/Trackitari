"use server";

import { z } from "zod";
import { parseMoney } from "@/domain/money";
import { memberAction } from "@/server/action";
import * as expenses from "@/server/expenses";

const amount = z.string().transform((text, context) => {
  const cents = parseMoney(text);
  if (cents) return cents;
  context.addIssue({ code: "custom", message: "Enter what you spent, such as 45 or 12.50." });
  return z.NEVER;
});

const expense = z.object({
  id: z.uuid().nullable(),
  projectId: z.uuid("Choose a client."),
  day: z.iso.date("Choose the day you spent it."),
  amount,
  description: z
    .string()
    .trim()
    .min(1, "Say what it was for.")
    .max(500, "That is too long. Keep it under 500 characters."),
  billable: z.boolean(),
});

export const saveExpense = memberAction(expense, (tx, member, { amount, ...input }) =>
  expenses.saveExpense(tx, member, { ...input, amountCents: amount }),
);

export const deleteExpense = memberAction(z.uuid(), (tx, member, id) => expenses.deleteExpense(tx, member, id));
