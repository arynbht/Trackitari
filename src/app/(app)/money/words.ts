import { formatMoney } from "@/domain/money";
import { daysBetween, formatDate } from "@/domain/time";
import type { InvoiceDocument } from "@/server/document";
import type { InvoiceRow } from "@/server/invoices";

/** What was paid over what is owed. All of it, once an invoice is void. */
export const paidTooMuch = ({ status, paidCents, balanceCents }: InvoiceDocument): number =>
  Math.max(0, status === "void" ? paidCents : -balanceCents);

export const lateness = (days: number): string => `${days} ${days === 1 ? "day" : "days"} late`;

type Standing = Omit<InvoiceRow, "id" | "clientId" | "clientName" | "color">;

/** Where an invoice stands, in a few words. */
export function standing(invoice: Standing, today: string): string {
  const { status, dueDate, issueDate, creditFor } = invoice;
  switch (status) {
    case "draft":
      return "Not sent yet";
    case "overdue":
      return lateness(daysBetween(dueDate, today));
    case "sent":
      return `Due ${formatDate(dueDate)}`;
    case "paid":
      return settled(invoice);
    case "credit":
      return `Taken off ${creditFor}`;
    case "void":
      return invoice.paidCents > 0
        ? `Void, ${formatMoney(invoice.paidCents, invoice.currency)} to give back`
        : `Void, was dated ${formatDate(issueDate)}`;
  }
}

/** Nothing is left to pay, because it was paid, credited, or both. More than all of it goes back. */
function settled({ balanceCents, creditedCents, totalCents, currency }: Standing): string {
  if (balanceCents < 0) return `Paid, ${formatMoney(-balanceCents, currency)} to give back`;
  return creditedCents === totalCents ? "Credited in full" : "Paid";
}

/** The Money page's sentence: what is owed, then the part of it that is late. */
export function owedHeadline(rows: Pick<InvoiceRow, "status" | "balanceCents">[], currency: string) {
  const sum = (status: string) => rows.filter((r) => r.status === status).reduce((n, r) => n + r.balanceCents, 0);
  const late = sum("overdue");
  const owed = late + sum("sent");
  if (!owed) return { title: "Nobody owes you anything right now." };
  return {
    title: `You are owed ${formatMoney(owed, currency)}${late ? "," : "."}`,
    attention: late ? `and ${late === owed ? "all" : formatMoney(late, currency)} of it is late.` : undefined,
  };
}
