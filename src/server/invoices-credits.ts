import "server-only";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { invoiceLines, invoices, invoiceTotals } from "@/db/schema";
import { creditParts, type Left } from "@/domain/credit";
import { formatMoney } from "@/domain/money";
import { localDate } from "@/domain/time";
import { Refusal } from "./action";
import { hold, holdClientOf, totalsOf } from "./invoices";
import type { Member } from "./member";

export type CreditInput = {
  /** Before tax. Null for everything that is left. */
  netCents: number | null;
  /** The client reads it on the credit. */
  reason: string;
};

/** What an invoice was for, less the credits that stand. */
export async function leftToCredit(tx: Db, invoiceId: string): Promise<Left> {
  const whole = await totalsOf(tx, invoiceId);
  const credits = await tx
    .select({ subtotalCents: invoiceTotals.subtotalCents, discountCents: invoiceTotals.discountCents })
    .from(invoiceTotals)
    .where(
      and(
        eq(invoiceTotals.creditsInvoiceId, invoiceId),
        isNotNull(invoiceTotals.sentAt),
        isNull(invoiceTotals.voidedAt),
      ),
    );
  const credited = credits.reduce((sum, credit) => sum + credit.subtotalCents - credit.discountCents, 0);
  return {
    netCents: whole.subtotalCents - whole.discountCents - credited,
    totalCents: whole.totalCents - whole.creditedCents,
  };
}

/**
 * Takes money off an invoice that was sent, with a credit that has its own number. It is final at once,
 * like an invoice that is sent, so there is never a half-made one. An invoice that was already paid can
 * be credited too: it then shows what the client is owed back.
 */
export async function creditInvoice(
  tx: Db,
  member: Member,
  invoiceId: string,
  { netCents, reason }: CreditInput,
  now: Date,
): Promise<string> {
  await holdClientOf(tx, invoiceId);
  const invoice = await hold(tx, member, invoiceId);
  if (invoice.kind === "credit") throw new Refusal("This is a credit already. Credit the invoice it is for.");
  if (!invoice.sentAt) throw new Refusal("This is still a draft, so change it instead.");
  if (invoice.voidedAt) throw new Refusal("This invoice is void, so there is nothing to take off it.");
  const left = await leftToCredit(tx, invoiceId);
  if (left.totalCents <= 0) throw new Refusal(`All of ${invoice.number} has been credited already.`);
  if (netCents !== null && netCents > left.netCents) {
    const most = formatMoney(left.netCents, invoice.currency);
    const beforeTax = invoice.taxBasisPoints ? " before tax" : "";
    throw new Refusal(`Only ${most}${beforeTax} is left to credit on this invoice.`);
  }
  const parts = creditParts(left, invoice.taxBasisPoints, netCents ?? left.netCents);
  return writeCredit(tx, member, invoice, { ...parts, reason }, localDate(now, member.timezone), now);
}

async function writeCredit(
  tx: Db,
  member: Member,
  invoice: typeof invoices.$inferSelect,
  parts: ReturnType<typeof creditParts> & { reason: string },
  today: string,
  now: Date,
): Promise<string> {
  const { workspaceId } = member;
  const [credit] = await tx
    .insert(invoices)
    .values({
      workspaceId,
      clientId: invoice.clientId,
      kind: "credit",
      creditsInvoiceId: invoice.id,
      currency: invoice.currency,
      issueDate: today,
      dueDate: today,
      taxBasisPoints: parts.taxBasisPoints,
      createdBy: member.userId,
    })
    .returning({ id: invoices.id });
  if (!credit) throw new Error("The credit was not made");
  const line = { workspaceId, invoiceId: credit.id };
  await tx
    .insert(invoiceLines)
    .values([
      { ...line, position: 1, description: parts.reason, amountCents: parts.netCents },
      ...(parts.taxLineCents
        ? [
            {
              ...line,
              position: 2,
              description: `Tax, ${invoice.taxBasisPoints / 100}%`,
              amountCents: parts.taxLineCents,
            },
          ]
        : []),
    ]);
  await tx
    .update(invoices)
    .set({ number: sql`public.take_invoice_number(${workspaceId})`, sentAt: now })
    .where(eq(invoices.id, credit.id));
  return credit.id;
}
