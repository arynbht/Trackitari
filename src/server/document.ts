import "server-only";
import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { rowsOf, type Db } from "@/db/client";
import { clients, invoiceLines, invoices, invoiceTotals, payments } from "@/db/schema";
import { sender, totalsOf, type InvoiceStatus } from "./invoices";
import type { Member } from "./member";

type Party = { name: string; address: string };

/** An invoice or a credit as it reads on paper. The app, the PDF and the client's page all show this. */
export type InvoiceDocument = {
  id: string;
  kind: "invoice" | "credit";
  /** The invoice a credit is for. Null for an invoice. */
  creditFor: { id: string; number: string | null } | null;
  number: string | null;
  status: InvoiceStatus;
  currency: string;
  issueDate: string;
  dueDate: string;
  periodStart: string | null;
  periodEnd: string | null;
  from: Party;
  to: Party;
  note: string;
  footer: string;
  voidReason: string;
  lines: {
    id: string;
    heading: string;
    workDate: string | null;
    description: string;
    minutes: number | null;
    rateCents: number | null;
    amountCents: number;
  }[];
  subtotalCents: number;
  discountCents: number;
  taxBasisPoints: number;
  taxCents: number;
  totalCents: number;
  paidCents: number;
  creditedCents: number;
  /** Below zero when more was paid than is owed. Always zero for a credit. */
  balanceCents: number;
  /** The credits that stand against it. */
  credits: { id: string; number: string | null; issueDate: string; totalCents: number }[];
  payments: { id: string; amountCents: number; method: string; receivedOn: string; note: string }[];
};

type Parties = { from: Party; to: Party; footer: string };

async function documentOf(tx: Db, id: string, parties: Parties): Promise<InvoiceDocument | null> {
  const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, id));
  if (!invoice) return null;
  const totals = await totalsOf(tx, id);
  const { heading, workDate, description, minutes, rateCents, amountCents } = invoiceLines;
  const lines = await tx
    .select({ id: invoiceLines.id, heading, workDate, description, minutes, rateCents, amountCents })
    .from(invoiceLines)
    .where(eq(invoiceLines.invoiceId, id))
    // Your own lines have no project and go last.
    .orderBy(sql`${heading} = ''`, asc(heading), sql`${workDate} nulls last`, asc(invoiceLines.position));
  const paid = await tx
    .select({
      id: payments.id,
      amountCents: payments.amountCents,
      method: payments.method,
      receivedOn: payments.receivedOn,
      note: payments.note,
    })
    .from(payments)
    .where(eq(payments.invoiceId, id))
    .orderBy(asc(payments.receivedOn), asc(payments.createdAt));
  return {
    id,
    kind: invoice.kind,
    creditFor: invoice.creditsInvoiceId ? await numberOf(tx, invoice.creditsInvoiceId) : null,
    number: invoice.number,
    status: totals.status as InvoiceStatus,
    currency: invoice.currency,
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate,
    periodStart: invoice.periodStart,
    periodEnd: invoice.periodEnd,
    ...parties,
    // It says how to pay, and nobody pays a credit.
    footer: invoice.kind === "credit" ? "" : parties.footer,
    note: invoice.note,
    voidReason: invoice.voidReason,
    lines,
    subtotalCents: totals.subtotalCents,
    discountCents: totals.discountCents,
    taxBasisPoints: invoice.taxBasisPoints,
    taxCents: totals.taxCents,
    totalCents: totals.totalCents,
    paidCents: totals.paidCents,
    creditedCents: totals.creditedCents,
    balanceCents: totals.balanceCents,
    credits: totals.creditedCents ? await creditsOn(tx, id) : [],
    payments: paid,
  };
}

async function numberOf(tx: Db, id: string) {
  const [found] = await tx
    .select({ id: invoices.id, number: invoices.number })
    .from(invoices)
    .where(eq(invoices.id, id));
  return found ?? null;
}

const creditsOn = (tx: Db, invoiceId: string) =>
  tx
    .select({
      id: invoiceTotals.invoiceId,
      number: invoiceTotals.number,
      issueDate: invoiceTotals.issueDate,
      totalCents: invoiceTotals.totalCents,
    })
    .from(invoiceTotals)
    .where(
      and(
        eq(invoiceTotals.creditsInvoiceId, invoiceId),
        isNotNull(invoiceTotals.sentAt),
        isNull(invoiceTotals.voidedAt),
      ),
    )
    .orderBy(asc(invoiceTotals.sentAt), asc(invoiceTotals.number));

/** For someone in the workspace. Null when it isn't theirs to see. */
export async function invoiceForMember(tx: Db, member: Member, id: string) {
  const [to] = await tx
    .select({
      clientId: clients.id,
      name: clients.name,
      address: clients.address,
      email: clients.email,
      color: clients.color,
      workspaceId: clients.workspaceId,
    })
    .from(invoices)
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .where(eq(invoices.id, id));
  if (!to || to.workspaceId !== member.workspaceId) return null;
  const { footer, ...from } = await sender(tx, member.workspaceId);
  const document = await documentOf(tx, id, { from, to: { name: to.name, address: to.address }, footer });
  return document && { document, client: { id: to.clientId, email: to.email, color: to.color } };
}

export type LinkOwner = {
  clientId: string;
  clientName: string;
  clientAddress: string;
  workspaceId: string;
  workspaceName: string;
  workspaceAddress: string;
  footer: string;
  currency: string;
};

/** Whose page a client link opens. Null when the link is wrong, turned off or too old. */
export async function linkOwner(tx: Db): Promise<LinkOwner | null> {
  const found = await tx.execute(sql`select client_id as "clientId", client_name as "clientName",
    client_address as "clientAddress", workspace_id as "workspaceId", workspace_name as "workspaceName",
    workspace_address as "workspaceAddress", invoice_footer as footer, currency from public.client_page()`);
  return rowsOf<LinkOwner>(found)[0] ?? null;
}

/** For someone who opened a client link. The database only shows them their own sent invoices. */
export async function invoiceForClient(tx: Db, owner: LinkOwner, id: string): Promise<InvoiceDocument | null> {
  return documentOf(tx, id, {
    from: { name: owner.workspaceName, address: owner.workspaceAddress },
    to: { name: owner.clientName, address: owner.clientAddress },
    footer: owner.footer,
  });
}
