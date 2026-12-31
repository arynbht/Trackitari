import { notFound } from "next/navigation";
import { z } from "zod";
import { clientInvoice } from "@/server/client-page";
import { pdfResponse } from "@/server/invoice-pdf";

export async function GET(_: Request, { params }: RouteContext<"/c/[token]/[invoice]/pdf">): Promise<Response> {
  const { token, invoice } = await params;
  const found = z.uuid().safeParse(invoice).success ? await clientInvoice(token, invoice) : null;
  if (!found) notFound();
  return pdfResponse(found.invoice);
}
