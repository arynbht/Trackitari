import { z } from "zod";
import { asService } from "@/db/client";
import { now } from "@/server/clock";
import { takeSigns } from "@/server/devices";

const LARGEST = 20_000;

const body = z.object({
  signs: z.array(z.object({ repo: z.string().max(200), at: z.coerce.date() })).max(50),
});

/** Where someone's own computer says they were working in a repository. It is let in by its key. */
export async function POST(request: Request): Promise<Response> {
  const token = /^Bearer ([\w-]{43})$/.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return Response.json({ error: "Send this computer's key." }, { status: 401 });
  const text = await request.text();
  const sent = text.length <= LARGEST ? body.safeParse(parse(text)) : null;
  if (!sent?.success) return Response.json({ error: "Send up to 50 signs, each a repo and a time." }, { status: 400 });
  const kept = await asService((tx) => takeSigns(tx, token, sent.data.signs, now()));
  if (kept === null) return Response.json({ error: "This key is turned off." }, { status: 401 });
  return Response.json({ kept });
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
