import type { InvoiceState } from "./invoice-state";
import { formatMoney } from "./money";
import { formatDate } from "./time";

export type EmailedInvoice = {
  printedNumber: string;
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
  const { printedNumber: number, from, to } = invoice;
  return mailto(email, `Invoice ${number} from ${from.name}`, [
    "Hello,",
    "",
    `Attached is invoice ${number} for ${to.name}. ${moneyOf(invoice)}`,
    "",
    "Thank you,",
    from.name,
  ]);
}

export type EmailedCredit = Pick<EmailedInvoice, "printedNumber" | "from" | "to" | "totalCents" | "currency"> & {
  creditFor: { printedNumber: string };
};

/** A new email to send a credit with. */
export function creditEmail(credit: EmailedCredit, email: string): string {
  const { printedNumber: number, creditFor, from, to, totalCents, currency } = credit;
  return mailto(email, `Credit ${number} from ${from.name}`, [
    "Hello,",
    "",
    `Attached is credit ${number} for ${to.name}. It takes ${formatMoney(totalCents, currency)} off invoice ${creditFor.printedNumber}.`,
    "",
    "Thank you,",
    from.name,
  ]);
}

/** The address that opens a new email in the person's own mail program, with the words written. */
export function mailto(email: string, subject: string, lines: string[]): string {
  const address = encodeURIComponent(email).replaceAll("%40", "@");
  return `mailto:${address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join("\r\n"))}`;
}

function moneyOf({
  printedNumber: number,
  state,
  totalCents,
  balanceCents,
  currency,
  dueDate,
}: EmailedInvoice): string {
  const total = formatMoney(totalCents, currency);
  if (state === "credited") return `It came to ${total} and is credited in full.`;
  if (state === "paid") return `It comes to ${total} and is paid.`;
  const owed =
    balanceCents < totalCents ? `${formatMoney(balanceCents, currency)} of ${total} is still to pay. It` : total;
  const due = `${state === "late" ? "was" : "is"} due by ${formatDate(dueDate, "full")}`;
  return `${owed} ${due}. Please put the reference Invoice ${number} on your payment.`;
}
