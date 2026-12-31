import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { files } from "@/db/schema";
import { Refusal } from "./action";
import type { Member } from "./member";

/** A little under what the host lets one request carry. */
export const MOST_BYTES = 4 * 1024 * 1024;

export type FileRow = {
  id: string;
  name: string;
  sizeBytes: number;
  createdAt: Date;
  projectId: string | null;
  uploadedBy: string | null;
};

/** Who a file is for: a client, one of their projects, or nobody, which makes it a receipt. */
export type FileFor = { clientId: string; projectId?: string | null } | null;

/** Keeps a file. The database decides who may add one there, and later who may open it. */
export async function keepFile(tx: Db, member: Member, upload: File, owner: FileFor): Promise<string> {
  if (!upload.size) throw new Refusal("That file is empty. Choose another.");
  if (upload.size > MOST_BYTES) throw new Refusal("That file is over 4 MB. Make it smaller, or link to it in a note.");
  const [kept] = await tx
    .insert(files)
    .values({
      workspaceId: member.workspaceId,
      clientId: owner?.clientId ?? null,
      projectId: owner?.projectId ?? null,
      uploadedBy: member.userId,
      name: tidyName(upload.name),
      contentType: upload.type.slice(0, 120) || "application/octet-stream",
      sizeBytes: upload.size,
      content: new Uint8Array(await upload.arrayBuffer()),
    })
    .returning({ id: files.id });
  if (!kept) throw new Error("The file was not saved");
  return kept.id;
}

/** The name without folders or control characters, and short enough to keep. Its ending stays. */
export function tidyName(name: string): string {
  const last = name.split(/[\\/]/).at(-1) ?? "";
  const clean = last.replace(/[\u0000-\u001f\u007f]/g, "").trim() || "File";
  if (clean.length <= 200) return clean;
  const ending = /\.[^.]{1,12}$/.exec(clean)?.[0] ?? "";
  return clean.slice(0, 200 - ending.length) + ending;
}

/** A client's files, or one project's, the newest first. */
export async function filesOf(
  tx: Db,
  member: Member,
  { clientId, projectId }: { clientId: string; projectId?: string },
): Promise<FileRow[]> {
  const { id, name, sizeBytes, createdAt, uploadedBy } = files;
  return tx
    .select({ id, name, sizeBytes, createdAt, projectId: files.projectId, uploadedBy })
    .from(files)
    .where(
      and(
        eq(files.workspaceId, member.workspaceId),
        eq(files.clientId, clientId),
        projectId ? eq(files.projectId, projectId) : sql`true`,
      ),
    )
    .orderBy(desc(createdAt), desc(id));
}

/** One file with what is in it, or null. `id` comes from the address bar. */
export async function openFile(tx: Db, member: Member, id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  const [file] = await tx
    .select({ name: files.name, contentType: files.contentType, content: files.content })
    .from(files)
    .where(and(eq(files.id, id), eq(files.workspaceId, member.workspaceId)));
  return file ?? null;
}

export async function deleteFile(tx: Db, member: Member, id: string): Promise<void> {
  const gone = await tx
    .delete(files)
    .where(and(eq(files.id, id), eq(files.workspaceId, member.workspaceId)))
    .returning({ id: files.id });
  if (!gone.length) throw new Refusal("That file can't be deleted. Reload the page.");
}
