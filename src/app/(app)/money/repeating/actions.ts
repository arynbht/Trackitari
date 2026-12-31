"use server";

import { z } from "zod";
import { parseMoney } from "@/domain/money";
import { memberAction } from "@/server/action";
import * as repeating from "@/server/repeating";

const id = z.uuid();

const amount = z.string().transform((text, context) => {
  const cents = parseMoney(text);
  if (cents) return cents;
  context.addIssue({ code: "custom", message: "Enter an amount, such as 250 or 99.50." });
  return z.NEVER;
});

const bill = z.object({
  id: id.nullable(),
  clientId: z.uuid("Choose a client."),
  description: z.string().trim().min(1, "Say what this bill is for.").max(500, "That is too long."),
  amount,
  dayOfMonth: z.number().int().min(1).max(28, "Choose a day from 1 to 28."),
});

export const saveRepeating = memberAction(bill, (tx, member, { amount, ...input }) =>
  repeating.saveRepeating(tx, member, { ...input, amountCents: amount }),
);

export const pauseRepeating = memberAction(id, (tx, member, billId) => repeating.pauseRepeating(tx, member, billId));

export const resumeRepeating = memberAction(id, (tx, member, billId) => repeating.resumeRepeating(tx, member, billId));
