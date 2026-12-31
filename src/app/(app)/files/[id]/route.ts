import { asUser } from "@/db/client";
import { openFile } from "@/server/files";
import { requireMember } from "@/server/member";

/**
 * Always a download, never a page: someone else chose what is in it, and shown here it could act as
 * the person reading it.
 */
export async function GET(_request: Request, { params }: RouteContext<"/files/[id]">) {
  const member = await requireMember();
  const { id } = await params;
  const file = await asUser(member.userId, (tx) => openFile(tx, member, id));
  if (!file) return new Response("That file isn't there any more.", { status: 404 });
  return new Response(new Uint8Array(file.content), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
