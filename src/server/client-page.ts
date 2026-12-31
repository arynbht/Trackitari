import "server-only";
import { asc, desc, sql } from "drizzle-orm";
import { asClientLink } from "@/db/client";
import { invoiceTotals } from "@/db/schema";
import { invoiceForClient, linkOwner, type InvoiceDocument, type LinkOwner } from "./document";
import type { InvoiceStatus } from "./invoices";
import { hashToken } from "./tokens";

/** What a client sees at their link: who sent it and every invoice they were sent. Null for a dead link. */
export async function clientOverview(token: string) {
  return asClientLink(hashToken(token), async (tx) => {
    const owner = await linkOwner(tx);
    if (!owner) return null;
    const { invoiceId, number, dueDate, totalCents, balanceCents, status, currency, issueDate } = invoiceTotals;
    const invoices = await tx
      .select({
        id: invoiceId,
        number,
        issueDate,
        dueDate,
        totalCents,
        balanceCents,
        currency,
        status: sql<InvoiceStatus>`${status}`,
      })
      .from(invoiceTotals)
      .orderBy(sql`${status} in ('paid', 'void')`, asc(dueDate), desc(number));
    return { owner, invoices };
  });
}

/** One invoice at a client's link. Null when the link is dead or the invoice isn't theirs. */
export async function clientInvoice(
  token: string,
  id: string,
): Promise<{ owner: LinkOwner; invoice: InvoiceDocument } | null> {
  return asClientLink(hashToken(token), async (tx) => {
    const owner = await linkOwner(tx);
    const invoice = owner && (await invoiceForClient(tx, owner, id));
    return owner && invoice ? { owner, invoice } : null;
  });
}
