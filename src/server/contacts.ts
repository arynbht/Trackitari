import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { contacts } from "@/db/schema";
import { Refusal } from "./action";
import type { Member } from "./member";

const GONE = "That person isn't there any more. Reload the page.";

export type ContactRow = { id: string; name: string; role: string; email: string; phone: string };

/** The people at a client. The database shows them to owners and managers only. */
export async function contactsOf(tx: Db, member: Member, clientId: string): Promise<ContactRow[]> {
  const { id, name, role, email, phone } = contacts;
  return tx
    .select({ id, name, role, email, phone })
    .from(contacts)
    .where(and(eq(contacts.workspaceId, member.workspaceId), eq(contacts.clientId, clientId)))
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

function refuseUnlessManager(member: Member) {
  if (!member.canManage) throw new Refusal("Only an owner or a manager can change who works at a client.");
}

export async function saveContact(tx: Db, member: Member, input: z.output<typeof contactForm>): Promise<void> {
  refuseUnlessManager(member);
  const { id, clientId, ...details } = input;
  if (!id) {
    await tx.insert(contacts).values({ workspaceId: member.workspaceId, clientId, ...details });
    return;
  }
  const changed = await tx
    .update(contacts)
    .set(details)
    .where(and(eq(contacts.id, id), eq(contacts.clientId, clientId), eq(contacts.workspaceId, member.workspaceId)))
    .returning({ id: contacts.id });
  if (!changed.length) throw new Refusal(GONE);
}

export async function deleteContact(tx: Db, member: Member, id: string): Promise<void> {
  refuseUnlessManager(member);
  const gone = await tx
    .delete(contacts)
    .where(and(eq(contacts.id, id), eq(contacts.workspaceId, member.workspaceId)))
    .returning({ id: contacts.id });
  if (!gone.length) throw new Refusal(GONE);
}
