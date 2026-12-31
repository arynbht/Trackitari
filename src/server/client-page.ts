import "server-only";
import { asc, desc, sql } from "drizzle-orm";
import { asClientLink, type Db } from "@/db/client";
import { estimateLines, estimates, invoiceTotals } from "@/db/schema";
import { invoiceForClient, linkOwner, type InvoiceDocument, type LinkOwner } from "./document";
import type { InvoiceStatus } from "./invoices";
import { hashToken } from "./tokens";

/** What a client sees at their link: who sent it and every invoice and credit they were sent. Null for a dead link. */
export async function clientOverview(token: string) {
  return asClientLink(hashToken(token), async (tx) => {
    const owner = await linkOwner(tx);
    if (!owner) return null;
    const { invoiceId, number, dueDate, totalCents, creditedCents, balanceCents, status, currency, issueDate } =
      invoiceTotals;
    const invoices = await tx
      .select({
        id: invoiceId,
        number,
        issueDate,
        dueDate,
        totalCents,
        creditedCents,
        balanceCents,
        /** The invoice a credit is for. */
        creditFor: sql<string | null>`(select i.number from public.invoices i
          where i.id = ${invoiceTotals.creditsInvoiceId})`,
        currency,
        status: sql<InvoiceStatus>`${status}`,
      })
      .from(invoiceTotals)
      .orderBy(sql`${status} in ('paid', 'void', 'credit')`, asc(dueDate), desc(number));
    return { owner, currency: owner.currency, invoices, estimates: await estimatesAtLink(tx) };
  });
}

export type ClientEstimate = {
  id: string;
  title: string;
  validUntil: string | null;
  acceptedAt: Date | null;
  declinedAt: Date | null;
  lines: { id: string; description: string; minutes: number | null; amountCents: number }[];
  totalCents: number;
};

/** The database shows this role the estimates sent to this client, so there is nothing to filter. */
async function estimatesAtLink(tx: Db): Promise<ClientEstimate[]> {
  const rows = await tx
    .select({
      id: estimates.id,
      title: estimates.title,
      validUntil: estimates.validUntil,
      acceptedAt: estimates.acceptedAt,
      declinedAt: estimates.declinedAt,
    })
    .from(estimates)
    .orderBy(desc(estimates.sentAt));
  if (!rows.length) return [];
  const { id, estimateId, description, minutes, amountCents, position } = estimateLines;
  const lines = await tx
    .select({ id, estimateId, description, minutes, amountCents })
    .from(estimateLines)
    .orderBy(asc(position));
  return rows.map((estimate) => {
    const own = lines.filter((line) => line.estimateId === estimate.id);
    return { ...estimate, lines: own, totalCents: own.reduce((sum, line) => sum + line.amountCents, 0) };
  });
}

/** A client's yes or no. The database lets it be said once, while the estimate still stands. */
export async function answerEstimate(token: string, id: string, accept: boolean): Promise<void> {
  await asClientLink(hashToken(token), (tx) => tx.execute(sql`select public.answer_estimate(${id}, ${accept})`));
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
