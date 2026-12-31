import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { Resend } from "resend";
import { z } from "zod";
import { asService, type Db } from "@/db/client";
import { expenses, files, receiptInboxes } from "@/db/schema";
import { receiptType } from "@/domain/receipt";
import { env } from "./env";
import { MOST_BYTES, tidyName } from "./files";
import { peopleOf } from "./people";

/** More than a trip's receipts in one email is more likely a mistake, or someone filling the space. */
const MOST_IN_ONE = 10;
/** Someone who got hold of an address can't fill the workspace with receipts nobody asked for. */
const MOST_WAITING = 100;
const MOST_WAITING_BYTES = 40_000_000;
/** Smaller pictures are logos and signatures. */
const LEAST_PHOTO_BYTES = 10_000;
/** Some programs send a PDF or a photo without saying what it is, so that is looked at too. */
const MAYBE_A_RECEIPT = /^(application\/(pdf|octet-stream|x-pdf)|image\/(jpe?g|png|webp|hei[cf]))\b/i;

const received = z.object({
  type: z.literal("email.received"),
  data: z.object({
    email_id: z.string().min(1).max(200),
    to: z.array(z.string()),
    cc: z.array(z.string()).nullish(),
    bcc: z.array(z.string()).nullish(),
    received_for: z.array(z.string()).nullish(),
  }),
});

export type ReceivedEmail = z.infer<typeof received>["data"];

/**
 * What Resend says has happened, or null when it wasn't signed by Resend in the last five minutes.
 * The signature covers the message's id, its time and every byte of the body.
 */
export function readReceiptEvent(body: string, headers: Headers): unknown {
  if (!env.receipts) return null;
  const header = (name: string) => headers.get(`svix-${name}`) ?? headers.get(`webhook-${name}`) ?? "";
  try {
    return new Resend(env.receipts.resendKey).webhooks.verify({
      payload: body,
      headers: { id: header("id"), timestamp: header("timestamp"), signature: header("signature") },
      webhookSecret: env.receipts.webhookSecret,
    });
  } catch {
    return null;
  }
}

/** The email in a message from Resend, or null when it tells of something else. */
export const receivedEmail = (event: unknown): ReceivedEmail | null => received.safeParse(event).data?.data ?? null;

type Attachment = { id: string; name: string; contentType: string; sizeBytes: number; url: string };

/** Where the attachments are read from. */
export type Mailbox = {
  attachmentsOf: (emailId: string) => Promise<Attachment[]>;
  download: (url: string) => Promise<Uint8Array | null>;
};

/**
 * Keeps the photos and PDFs of an email as receipts of the person it was sent to. Anything in it can
 * have been written by anyone, so only the attachments are used, and what each one is is read from the
 * file itself. Returns how many were kept. The same email again keeps nothing.
 */
export async function takeReceipts(email: ReceivedEmail, mailbox: Mailbox = resendMailbox()): Promise<number> {
  const inboxes = await inboxesOf(email);
  if (!inboxes.length) return 0;
  const attachments = (await mailbox.attachmentsOf(email.email_id))
    .filter(
      ({ contentType, sizeBytes }) => MAYBE_A_RECEIPT.test(contentType) && sizeBytes > 0 && sizeBytes <= MOST_BYTES,
    )
    .slice(0, MOST_IN_ONE);
  let kept = 0;
  for (const attachment of attachments) {
    const externalId = `resend/${email.email_id}/${attachment.id}`;
    const wanted = await asService((tx) => stillWanted(tx, inboxes, externalId));
    if (!wanted.length) continue;
    const content = await mailbox.download(attachment.url);
    const type = content && receiptType(content);
    if (!type || (type.contentType !== "application/pdf" && content.length < LEAST_PHOTO_BYTES)) continue;
    const added = await asService((tx) =>
      tx
        .insert(files)
        .values(
          wanted.map(({ workspaceId, userId }) => ({
            workspaceId,
            uploadedBy: userId,
            name: tidyName(attachment.name || `Receipt${type.ending}`),
            contentType: type.contentType,
            sizeBytes: content.length,
            content,
            externalId,
          })),
        )
        .onConflictDoNothing({ target: [files.workspaceId, files.externalId] })
        .returning({ id: files.id }),
    );
    kept += added.length;
  }
  return kept;
}

type Inbox = { workspaceId: string; userId: string };

/** Whose addresses the email was sent to, one for a workspace, and only people who are still in it. */
async function inboxesOf({ to, cc, bcc, received_for }: ReceivedEmail): Promise<Inbox[]> {
  const domain = env.receipts?.domain;
  const tokens = [to, cc, bcc, received_for]
    .flatMap((addresses) => addresses ?? [])
    .map((address) => (/<([^<>]*)>\s*$/.exec(address)?.[1] ?? address).trim().toLowerCase().split("@"))
    .flatMap(([token, at, ...rest]) => (token && at === domain && !rest.length ? [token] : []));
  if (!tokens.length) return [];
  return asService(async (tx) => {
    const found = await tx.select().from(receiptInboxes).where(inArray(receiptInboxes.token, tokens));
    const inboxes = new Map<string, Inbox>();
    for (const { workspaceId, userId } of found) {
      const people = await peopleOf(tx, workspaceId);
      if (people.some((person) => person.userId === userId)) inboxes.set(workspaceId, { workspaceId, userId });
    }
    return [...inboxes.values()];
  });
}

/** The inboxes that don't have this attachment yet and aren't full. */
async function stillWanted(tx: Db, inboxes: Inbox[], externalId: string): Promise<Inbox[]> {
  const wanted = [];
  for (const inbox of inboxes) {
    const known = await tx.$count(
      files,
      and(eq(files.workspaceId, inbox.workspaceId), eq(files.externalId, externalId)),
    );
    const [...waiting] = await tx
      .select({ sizeBytes: files.sizeBytes })
      .from(files)
      .leftJoin(expenses, eq(expenses.receiptId, files.id))
      .where(
        and(
          eq(files.workspaceId, inbox.workspaceId),
          eq(files.uploadedBy, inbox.userId),
          isNull(files.clientId),
          isNull(expenses.id),
        ),
      )
      .limit(MOST_WAITING);
    const bytes = waiting.reduce((sum, { sizeBytes }) => sum + sizeBytes, 0);
    if (!known && waiting.length < MOST_WAITING && bytes < MOST_WAITING_BYTES) wanted.push(inbox);
  }
  return wanted;
}

function resendMailbox(): Mailbox {
  return {
    attachmentsOf: async (emailId) => {
      if (!env.receipts) throw new Error("Receipts by email aren't set up");
      const { receiving } = new Resend(env.receipts.resendKey).emails;
      const { data, error } = await receiving.attachments.list({ emailId });
      if (error) throw new Error(`Resend didn't give the attachments: ${error.name}`);
      return data.data.map(({ id, filename, content_type, size, download_url }) => ({
        id,
        name: filename ?? "",
        contentType: content_type,
        sizeBytes: size,
        url: download_url,
      }));
    },
    download,
  };
}

/** The bytes at an address Resend gave, or null when there are more than a receipt can have. */
export async function download(url: string): Promise<Uint8Array | null> {
  if (new URL(url).protocol !== "https:") throw new Error("An attachment's address isn't secure");
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok || !response.body) throw new Error(`An attachment couldn't be read: ${response.status}`);
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of response.body) {
    size += part.length;
    // What Resend said about the size isn't proof, so it is counted as it comes in.
    if (size > MOST_BYTES) return null;
    parts.push(part);
  }
  return new Uint8Array(Buffer.concat(parts));
}
