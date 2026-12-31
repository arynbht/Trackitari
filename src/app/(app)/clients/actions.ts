"use server";

import { z } from "zod";
import { parseMoney } from "@/domain/money";
import { memberAction } from "@/server/action";
import * as clients from "@/server/clients";

const rate = z
  .string()
  .trim()
  .transform((text, context) => {
    if (!text) return null;
    const cents = parseMoney(text);
    if (cents !== null) return cents;
    context.addIssue({ code: "custom", message: "Enter the hourly rate as an amount, such as 120 or 95.50." });
    return z.NEVER;
  });

const paymentDays = z
  .string()
  .trim()
  .refine((text) => !text || (/^\d{1,3}$/.test(text) && Number(text) <= 365), "Enter days to pay, from 0 to 365.")
  .transform((text) => (text ? Number(text) : null));

const client = z.object({
  id: z.uuid().nullable(),
  name: z.string().trim().min(1, "Enter the client's name.").max(160, "That name is too long."),
  email: z
    .string()
    .trim()
    .pipe(z.union([z.literal(""), z.email()], "That email address isn't complete.")),
  address: z.string().trim().max(2000, "That address is too long."),
  color: z.string().pipe(z.enum(["sun", "coral", "sky", "mint", "lilac", "sand"], "Choose a colour.")),
  rate,
  paymentDays,
  firstProject: z.string().trim().max(160, "That project name is too long."),
});

export const saveClient = memberAction(client, (tx, member, { rate, paymentDays, ...input }) =>
  clients.saveClient(tx, member, { ...input, rateCents: rate, paymentTermsDays: paymentDays }),
);
