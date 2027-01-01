import { mailTo } from "./invoice-email";
import { formatMoney } from "./money";
import { formatDate } from "./time";

export type EmailedEstimate = {
  number: number;
  title: string;
  from: { name: string };
  totalCents: number;
  currency: string;
  validUntil: string | null;
};

/** A new email to send an estimate with. The person adds the PDF themselves. */
export function estimateEmail({ number, title, from, totalCents, currency, validUntil }: EmailedEstimate, to: string) {
  const until = validUntil ? ` It holds until ${formatDate(validUntil, "full")}.` : "";
  return mailTo(to, `Estimate ${number} from ${from.name}: ${title}`, [
    "Hello,",
    "",
    `Attached is estimate ${number} for ${title}. It comes to ${formatMoney(totalCents, currency)}.${until}`,
    "",
    "If you would like to go ahead, reply to this email and say so.",
    "",
    "Thank you,",
    from.name,
  ]);
}
