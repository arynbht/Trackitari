"use server";

import { z } from "zod";
import { memberAction } from "@/server/action";
import * as clients from "@/server/clients";
import * as contacts from "@/server/contacts";
import { typedRate } from "@/server/rates";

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
    .pipe(z.union([z.literal(""), z.email("That email address isn't complete.")])),
  address: z.string().trim().max(2000, "That address is too long."),
  color: z.string().pipe(z.enum(["sun", "coral", "sky", "mint", "lilac", "sand"], "Choose a colour.")),
  rate: typedRate,
  paymentDays,
  roundMinutes: z
    .string()
    .refine((step) => ["", "1", "5", "6", "10", "15", "30", "60"].includes(step), "Choose how to round their time.")
    .transform((step) => (step ? Number(step) : null)),
  noteRequired: z.boolean(),
  firstProject: z.string().trim().max(160, "That project name is too long."),
});

export const saveClient = memberAction(client, (tx, member, { rate, paymentDays, ...input }) =>
  clients.saveClient(tx, member, { ...input, rateCents: rate, paymentTermsDays: paymentDays }),
);

export const saveContact = memberAction(contacts.contactForm, contacts.saveContact);
export const deleteContact = memberAction(z.uuid(), contacts.deleteContact);
