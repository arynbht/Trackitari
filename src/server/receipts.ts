import "server-only";
import { randomInt } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import type { Db } from "@/db/client";
import { expenses, files, profiles, receiptInboxes } from "@/db/schema";
import { receiptType } from "@/domain/receipt";
import { localDate } from "@/domain/time";
import { Refusal } from "./action";
import { env } from "./env";
import { deleteFile, keepFile } from "./files";
import type { Member } from "./member";

const LETTERS = "abcdefghijklmnopqrstuvwxyz0123456789";
const newAddress = () => Array.from({ length: 20 }, () => LETTERS[randomInt(LETTERS.length)]).join("");

function refuseUnlessManager(member: Member) {
  if (!member.canManage) throw new Refusal("Only owners and managers can record expenses.");
}

/** Keeps a photo or a PDF as a receipt that is on no expense yet. What it is told to be is not believed. */
export async function keepReceipt(tx: Db, member: Member, upload: File): Promise<string> {
  const type = receiptType(new Uint8Array(await upload.slice(0, 16).arrayBuffer()));
  // An empty or a too large file is refused by keepFile, in its own words.
  if (!type && upload.size) throw new Refusal("A receipt is a photo or a PDF. Choose one of those.");
  return keepFile(tx, member, new File([upload], upload.name, { type: type?.contentType }), null);
}

/**
 * Puts a receipt on an expense, also on one that is on an invoice: a receipt can come late, and it
 * changes nothing the client pays. The one that was there before is deleted.
 */
export async function putReceipt(
  tx: Db,
  member: Member,
  expenseId: string,
  receipt: { upload: File } | { fileId: string },
): Promise<void> {
  refuseUnlessManager(member);
  const [expense] = await tx
    .select({ receiptId: expenses.receiptId })
    .from(expenses)
    .where(and(eq(expenses.id, expenseId), eq(expenses.workspaceId, member.workspaceId)))
    .for("update");
  if (!expense) throw new Refusal("That expense isn't there any more. Reload the page.");
  const receiptId =
    "fileId" in receipt ? await holdWaiting(tx, member, receipt.fileId) : await keepReceipt(tx, member, receipt.upload);
  await tx.update(expenses).set({ receiptId }).where(eq(expenses.id, expenseId));
  if (expense.receiptId) await deleteFile(tx, member, expense.receiptId);
}

const waiting = (member: Member) =>
  and(eq(files.workspaceId, member.workspaceId), isNull(files.clientId), isNull(expenses.id));

/** A receipt that is on no expense, so two people can't both use it. */
async function holdWaiting(tx: Db, member: Member, id: string): Promise<string> {
  const [found] = await tx
    .select({ id: files.id })
    .from(files)
    .leftJoin(expenses, eq(expenses.receiptId, files.id))
    .where(and(eq(files.id, id), waiting(member)));
  if (!found) throw new Refusal("That receipt isn't waiting any more. Reload the page.");
  return found.id;
}

export type WaitingReceipt = Awaited<ReturnType<typeof waitingReceipts>>[number];

/** Receipts nobody has made into an expense yet, the newest first. Managers see everyone's. */
export async function waitingReceipts(tx: Db, member: Member) {
  const rows = await tx
    .select({
      id: files.id,
      name: files.name,
      createdAt: files.createdAt,
      uploadedBy: files.uploadedBy,
      person: profiles.name,
      email: profiles.email,
    })
    .from(files)
    .leftJoin(expenses, eq(expenses.receiptId, files.id))
    .leftJoin(profiles, eq(profiles.id, files.uploadedBy))
    .where(and(waiting(member), member.canManage ? undefined : eq(files.uploadedBy, member.userId)))
    .orderBy(desc(files.createdAt), desc(files.id));
  return rows.map(({ id, name, createdAt, uploadedBy, person, email }) => ({
    id,
    name,
    day: localDate(createdAt, member.timezone),
    /** Null when it is the person's own. */
    from: uploadedBy === member.userId ? null : person || email || "Someone who has left",
  }));
}

export async function deleteWaiting(tx: Db, member: Member, id: string): Promise<void> {
  await deleteFile(tx, member, await holdWaiting(tx, member, id));
}

/** Where this person can email receipts, or null when they have no address or it isn't set up here. */
export async function receiptAddress(tx: Db, member: Member): Promise<string | null> {
  if (!env.receipts) return null;
  const [inbox] = await tx
    .select({ token: receiptInboxes.token })
    .from(receiptInboxes)
    .where(and(eq(receiptInboxes.workspaceId, member.workspaceId), eq(receiptInboxes.userId, member.userId)));
  return inbox ? `${inbox.token}@${env.receipts.domain}` : null;
}

/** A first address, or a new one. Email to the old one is no longer taken from that moment. */
export async function newReceiptAddress(tx: Db, member: Member): Promise<void> {
  if (!env.receipts) throw new Refusal("Receipts by email aren't set up for this copy of Trackitari yet.");
  const token = newAddress();
  await tx
    .insert(receiptInboxes)
    .values({ workspaceId: member.workspaceId, userId: member.userId, token })
    .onConflictDoUpdate({ target: [receiptInboxes.workspaceId, receiptInboxes.userId], set: { token } });
}
