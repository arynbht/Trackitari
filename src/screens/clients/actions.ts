import { z } from "zod";
import * as clients from "@/data/clients";
import * as contacts from "@/data/contacts";
import * as notes from "@/data/notes";
import { typedRate } from "@/data/typed";
import { action } from "@/ui/app";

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

export const saveClient = action(client, (tx, _me, { rate, paymentDays, ...input }) =>
  clients.saveClient(tx, { ...input, rateCents: rate, paymentTermsDays: paymentDays }),
);

export const saveContact = action(contacts.contactForm, (tx, _me, input) => contacts.saveContact(tx, input));
export const deleteContact = action(z.uuid(), (tx, _me, id) => contacts.deleteContact(tx, id));

export const writeNote = action(notes.noteForm, (tx, _me, input, now) => notes.writeNote(tx, input, now));
export const deleteNote = action(z.uuid(), (tx, _me, id) => notes.deleteNote(tx, id));
