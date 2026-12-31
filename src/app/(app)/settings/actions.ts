"use server";

import { z } from "zod";
import { parseMoney } from "@/domain/money";
import { memberAction } from "@/server/action";
import * as settings from "@/server/settings";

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
  .refine((text) => /^\d{1,3}$/.test(text) && Number(text) <= 365, "Enter days to pay, from 0 to 365.")
  .transform(Number);

const you = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(120, "That name is too long."),
  timezone: z.string(),
  githubLogin: z.string().trim(),
});

const business = z.object({
  name: z.string().trim().min(1, "Enter the business name.").max(120, "That name is too long."),
  address: z.string().trim().max(2000, "That address is too long."),
  currency: z.string(),
  timezone: z.string(),
  rate,
});

const invoices = z.object({
  paymentDays,
  invoicePrefix: z.string().max(12, "Use a prefix of 12 characters or fewer."),
  invoiceFooter: z.string().trim().max(2000, "That footer is too long."),
});

export const saveYou = memberAction(you, settings.saveProfile);

export const saveBusiness = memberAction(business, (tx, member, { rate, ...input }) =>
  settings.saveWorkspace(tx, member, { ...input, defaultRateCents: rate }),
);

export const saveInvoices = memberAction(invoices, (tx, member, { paymentDays, ...input }) =>
  settings.saveWorkspace(tx, member, { ...input, paymentTermsDays: paymentDays }),
);
