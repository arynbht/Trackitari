import type { InvoiceState } from "./invoice-state";
import { formatMoney } from "./money";
import { formatDate } from "./time";

export type EmailedInvoice = {
  number: number;
  state: InvoiceState;
  from: { name: string };
  to: { name: string };
  totalCents: number;
  balanceCents: number;
  currency: string;
  dueDate: string;
};

/** A new email to send an invoice with. It never carries the bank details: those are on the PDF. */
export function invoiceEmail(invoice: EmailedInvoice, email: string): string {
  const { number, from, to } = invoice;
  const subject = `Invoice ${number} from ${from.name}`;
  return mailTo(email, subject, [
    "Hello,",
    "",
    `Attached is invoice ${number} for ${to.name}. ${moneyOf(invoice)}`,
    "",
    "Thank you,",
    from.name,
  ]);
}

/** The address that opens a new email with these words in it. */
export function mailTo(email: string, subject: string, lines: string[]): string {
  const address = encodeURIComponent(email).replaceAll("%40", "@");
  return `mailto:${address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join("\r\n"))}`;
}

function moneyOf({ number, state, totalCents, balanceCents, currency, dueDate }: EmailedInvoice): string {
  const total = formatMoney(totalCents, currency);
  if (state === "paid") return `It comes to ${total} and is paid.`;
  const owed =
    balanceCents < totalCents ? `${formatMoney(balanceCents, currency)} of ${total} is still to pay. It` : total;
  const due = `${state === "late" ? "was" : "is"} due by ${formatDate(dueDate, "full")}`;
  return `${owed} ${due}. Please put the reference Invoice ${number} on your payment.`;
}
