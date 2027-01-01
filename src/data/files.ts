import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { fromHex } from "@/domain/bytes";
import { kindOf, MOST_BYTES, tidyName, TOO_LARGE } from "@/domain/file-kind";
import { localDate } from "@/domain/time";
import type { Tx } from "./db";
import type { Me } from "./me";
import { Refusal } from "./refusal";
import { expenses, files } from "./schema";

/** A file the person chose, read from their computer. */
export type ChosenFile = { name: string; bytes: Uint8Array };

type Owner = { clientId: string; projectId?: string } | { expenseId: string };

export async function keepFile(tx: Tx, owner: Owner, { name, bytes }: ChosenFile, now: Date): Promise<string> {
  if (!bytes.length) throw new Refusal("That file is empty. Choose another.");
  if (bytes.length > MOST_BYTES) throw new Refusal(TOO_LARGE);
  const [kept] = await tx
    .insert(files)
    .values({ ...owner, name: tidyName(name), content: bytes, createdAt: now })
    .returning({ id: files.id });
  if (!kept) throw new Error("The file was not saved");
  return kept.id;
}

/** Puts a receipt on an expense in place of the one it had. A receipt can come after the invoice has gone. */
export async function putReceipt(tx: Tx, expenseId: string, receipt: ChosenFile, now: Date): Promise<void> {
  const [expense] = await tx.select({ id: expenses.id }).from(expenses).where(eq(expenses.id, expenseId));
  if (!expense) throw new Refusal("That expense isn't there any more.");
  // An empty or a too large file is refused by keepFile, in its own words.
  if (receipt.bytes.length && !kindOf(receipt.bytes)) {
    throw new Refusal("A receipt is a picture or a PDF. Choose one of those.");
  }
  await tx.delete(files).where(eq(files.expenseId, expenseId));
  await keepFile(tx, { expenseId }, receipt, now);
}

export type FileRow = { id: string; name: string; bytes: number; /** The day it was added. */ day: string };

/** The files about a client as a whole, or about one project, the newest first. */
export async function filesOf(
  tx: Tx,
  me: Me,
  { clientId, projectId }: { clientId: string; projectId?: string },
): Promise<FileRow[]> {
  const rows = await tx
    .select({
      id: files.id,
      name: files.name,
      bytes: sql<number>`length(${files.content})`,
      createdAt: files.createdAt,
    })
    .from(files)
    .where(and(eq(files.clientId, clientId), projectId ? eq(files.projectId, projectId) : isNull(files.projectId)))
    .orderBy(desc(files.createdAt), desc(files.id));
  return rows.map(({ createdAt, ...file }) => ({ ...file, day: localDate(createdAt, me.timezone) }));
}

/** One file with what is in it. */
export async function openFile(tx: Tx, id: string): Promise<ChosenFile> {
  const [file] = await tx
    .select({ name: files.name, hex: sql<string>`hex(${files.content})` })
    .from(files)
    .where(eq(files.id, id));
  if (!file) throw new Refusal("That file isn't there any more.");
  return { name: file.name, bytes: fromHex(file.hex) };
}

export async function deleteFile(tx: Tx, id: string): Promise<void> {
  const gone = await tx.delete(files).where(eq(files.id, id)).returning({ id: files.id });
  if (!gone.length) throw new Refusal("That file isn't there any more.");
}
