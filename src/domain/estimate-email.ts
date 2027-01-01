import { mailto } from "./invoice-email";
import { formatRange } from "./money";
import { formatDate } from "./time";

export type EmailedEstimate = {
  number: number;
  title: string;
  from: { name: string };
  totalCents: number;
  totalToCents: number;
  taxBasisPoints: number;
  lines: { optional: boolean }[];
  currency: string;
  validUntil: string | null;
};

/** A new email to send an estimate with. The person adds the PDF themselves. */
export function estimateEmail(estimate: EmailedEstimate, to: string) {
  const { number, title, from, totalCents, totalToCents, taxBasisPoints, lines, currency, validUntil } = estimate;
  const total = formatRange({ from: totalCents, to: totalToCents }, currency);
  const until = validUntil ? ` It holds until ${formatDate(validUntil, "full")}.` : "";
  return mailto(to, `Estimate ${number} from ${from.name}: ${title}`, [
    "Hello,",
    "",
    `Attached is estimate ${number} for ${title}. It comes to ${total}${taxBasisPoints ? ", tax included" : ""}.${until}`,
    "",
    ...(lines.some((line) => line.optional)
      ? ["Some parts are optional and priced apart, so tell me which of those you would like.", ""]
      : []),
    "If you would like to go ahead, reply to this email and say so.",
    "",
    "Thank you,",
    from.name,
  ]);
}
