import { env } from "@/server/env";
import { logFailure } from "@/server/log";
import { readReceiptEvent, receivedEmail, takeReceipts } from "@/server/receipts-mail";

/** A message only names the email and its attachments, so a real one is far smaller. */
const MOST_CHARACTERS = 1_000_000;

/**
 * Resend's messages about email that came in. Only signed ones are read. A failed one gets a 500, and
 * Resend sends it again. An address nobody has gets the same answer as one somebody has.
 */
export async function POST(request: Request): Promise<Response> {
  if (!env.receipts) return new Response("Receipts by email aren't set up here", { status: 404 });
  const body = await request.text();
  const event = body.length > MOST_CHARACTERS ? null : readReceiptEvent(body, request.headers);
  if (!event) return new Response("Not signed by Resend", { status: 401 });
  const email = receivedEmail(event);
  try {
    if (email) await takeReceipts(email);
  } catch (error) {
    // Caught here because the error of a failed insert carries the whole receipt, and Next would log it.
    logFailure("Taking a receipt failed", error);
    return new Response("Try again later", { status: 500 });
  }
  return new Response(null, { status: 204 });
}
