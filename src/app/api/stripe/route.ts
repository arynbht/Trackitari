import { asService } from "@/db/client";
import { handleStripeEvent, readStripeEvent } from "@/server/stripe";

/** Stripe's messages. Only signed ones are read. A failed one gets a 500, and Stripe sends it again. */
export async function POST(request: Request): Promise<Response> {
  const event = readStripeEvent(await request.text(), request.headers.get("stripe-signature"));
  if (!event) return new Response("Not signed by Stripe", { status: 400 });
  await asService((tx) => handleStripeEvent(tx, event));
  return new Response(null, { status: 204 });
}
