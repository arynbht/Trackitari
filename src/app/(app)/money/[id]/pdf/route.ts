import { notFound } from "next/navigation";
import { z } from "zod";
import { asUser } from "@/db/client";
import { invoiceForMember } from "@/server/document";
import { pdfResponse } from "@/server/invoice-pdf";
import { requireMember } from "@/server/member";

export async function GET(_: Request, { params }: RouteContext<"/money/[id]/pdf">): Promise<Response> {
  const member = await requireMember();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const found = await asUser(member.userId, (tx) => invoiceForMember(tx, member, id.data));
  if (!found) notFound();
  return pdfResponse(found.document);
}
