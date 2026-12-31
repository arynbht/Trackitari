import "server-only";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { notes, profiles } from "@/db/schema";
import { localDate } from "@/domain/time";
import { Refusal } from "./action";
import { now } from "./clock";
import type { Member } from "./member";
import { nameOf } from "./teammates";

export type NoteRow = {
  id: string;
  body: string;
  by: string;
  /** The day it was written, where the reader is. */
  day: string;
  canDelete: boolean;
};

/** What was written about a client as a whole, or about one project. The newest first. */
export async function notesOf(
  tx: Db,
  member: Member,
  { clientId, projectId }: { clientId: string; projectId?: string },
): Promise<NoteRow[]> {
  const rows = await tx
    .select({ id: notes.id, body: notes.body, by: nameOf, writtenBy: notes.writtenBy, createdAt: notes.createdAt })
    .from(notes)
    .leftJoin(profiles, eq(profiles.id, notes.writtenBy))
    .where(
      and(
        eq(notes.workspaceId, member.workspaceId),
        eq(notes.clientId, clientId),
        projectId ? eq(notes.projectId, projectId) : isNull(notes.projectId),
      ),
    )
    .orderBy(desc(notes.createdAt), desc(notes.id));
  return rows.map(({ createdAt, writtenBy, ...note }) => ({
    ...note,
    day: localDate(createdAt, member.timezone),
    canDelete: member.canManage || writtenBy === member.userId,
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

/** The database decides who may write where: anyone on a project, and only managers about a client. */
export async function writeNote(tx: Db, member: Member, note: z.output<typeof noteForm>): Promise<void> {
  await tx
    .insert(notes)
    .values({ workspaceId: member.workspaceId, writtenBy: member.userId, createdAt: now(), ...note });
}

export async function deleteNote(tx: Db, member: Member, id: string): Promise<void> {
  const gone = await tx
    .delete(notes)
    .where(and(eq(notes.id, id), eq(notes.workspaceId, member.workspaceId)))
    .returning({ id: notes.id });
  if (!gone.length) throw new Refusal("That note can't be deleted. Reload the page.");
}
