import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "./db";
import { contacts } from "./schema";
import { Refusal } from "./refusal";

const GONE = "That person isn't there any more.";

export type ContactRow = { id: string; name: string; role: string; email: string; phone: string };

/** The people at a client. */
export async function contactsOf(tx: Tx, clientId: string): Promise<ContactRow[]> {
  const { id, name, role, email, phone } = contacts;
  return tx
    .select({ id, name, role, email, phone })
    .from(contacts)
    .where(eq(contacts.clientId, clientId))
    .orderBy(asc(contacts.createdAt), asc(contacts.name));
}

export const contactForm = z.object({
  id: z.uuid().nullable(),
  clientId: z.uuid(),
  name: z.string().trim().min(1, "Enter their name.").max(160, "That name is too long."),
  role: z.string().trim().max(200, "Say what they do in fewer words."),
  email: z
    .string()
    .trim()
    .max(320, "That email address is too long.")
    .pipe(z.union([z.literal(""), z.email("That email address isn't complete.")])),
  phone: z.string().trim().max(60, "That phone number is too long."),
});

export async function saveContact(tx: Tx, input: z.output<typeof contactForm>): Promise<void> {
  const { id, clientId, ...details } = input;
  if (!id) {
    await tx.insert(contacts).values({ clientId, ...details });
    return;
  }
  const changed = await tx
    .update(contacts)
    .set(details)
    .where(and(eq(contacts.id, id), eq(contacts.clientId, clientId)))
    .returning({ id: contacts.id });
  if (!changed.length) throw new Refusal(GONE);
}

export async function deleteContact(tx: Tx, id: string): Promise<void> {
  const gone = await tx.delete(contacts).where(eq(contacts.id, id)).returning({ id: contacts.id });
  if (!gone.length) throw new Refusal(GONE);
}
