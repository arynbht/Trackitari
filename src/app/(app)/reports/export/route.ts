import { asUser } from "@/db/client";
import { Refusal } from "@/server/action";
import { requireMember } from "@/server/member";
import { download, type Download } from "@/server/reports/download";

/** Any report as a CSV or a PDF, from the same address its page has. */
export async function GET(request: Request) {
  const member = await requireMember();
  const params = Object.fromEntries(new URL(request.url).searchParams);
  let file: Download;
  try {
    file = await asUser(member.userId, (tx) => download(tx, member, params));
  } catch (error) {
    if (error instanceof Refusal) return new Response(error.message, { status: 403 });
    throw error;
  }
  return new Response(typeof file.body === "string" ? file.body : new Uint8Array(file.body), {
    headers: {
      "Content-Type": file.type,
      "Content-Disposition": `attachment; filename="${file.name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
