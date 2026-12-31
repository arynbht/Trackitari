import { timingSafeEqual } from "node:crypto";
import { now } from "@/server/clock";
import { env } from "@/server/env";
import { nightly } from "@/server/nightly";

/** Run once a night by the host's scheduler, which sends the secret with it. */
export async function GET(request: Request): Promise<Response> {
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const wanted = Buffer.from(`Bearer ${env.cronSecret}`);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
    return new Response("Not allowed", { status: 401 });
  }
  const failed = await nightly(now());
  return Response.json({ failed }, { status: failed ? 500 : 200 });
}
