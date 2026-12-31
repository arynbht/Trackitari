import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "./db";
import type { Me } from "./me";
import { notes } from "./schema";
import { localDate } from "@/domain/time";
import { Refusal } from "./refusal";

export type NoteRow = {
  id: string;
  body: string;
  /** The day it was written, where the reader is. */
  day: string;
};

/** What was written about a client as a whole, or about one project. The newest first. */
export async function notesOf(
  tx: Tx,
  me: Me,
  { clientId, projectId }: { clientId: string; projectId?: string },
): Promise<NoteRow[]> {
  const rows = await tx
    .select({ id: notes.id, body: notes.body, createdAt: notes.createdAt })
    .from(notes)
    .where(and(eq(notes.clientId, clientId), projectId ? eq(notes.projectId, projectId) : isNull(notes.projectId)))
    .orderBy(desc(notes.createdAt), desc(notes.id));
  return rows.map(({ createdAt, ...note }) => ({
    ...note,
    day: localDate(createdAt, me.timezone),
  }));
}

export const noteForm = z.object({
  clientId: z.uuid(),
  projectId: z.uuid().optional(),
  body: z
    .string()
    .trim()
    .min(1, "Write something first.")
    .max(4000, "That note is too long. Keep it under 4,000 letters."),
});

export async function writeNote(tx: Tx, note: z.output<typeof noteForm>, now: Date): Promise<void> {
  await tx.insert(notes).values({ createdAt: now, ...note });
}

export async function deleteNote(tx: Tx, id: string): Promise<void> {
  const gone = await tx.delete(notes).where(eq(notes.id, id)).returning({ id: notes.id });
  if (!gone.length) throw new Refusal("That note can't be deleted.");
}
