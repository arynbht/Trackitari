import { formatMoney } from "@/domain/money";
import { daysBetween, formatDate } from "@/domain/time";
import type { InvoiceRow } from "@/server/invoices";

export const lateness = (days: number): string => `${days} ${days === 1 ? "day" : "days"} late`;

type Dated = Pick<InvoiceRow, "status" | "dueDate" | "issueDate">;

/** Where an invoice stands, in a few words. */
export function standing({ status, dueDate, issueDate }: Dated, today: string): string {
  switch (status) {
    case "draft":
      return "Not sent yet";
    case "overdue":
      return lateness(daysBetween(dueDate, today));
    case "sent":
      return `Due ${formatDate(dueDate)}`;
    case "paid":
      return "Paid";
    case "void":
      return `Void, was dated ${formatDate(issueDate)}`;
  }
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
