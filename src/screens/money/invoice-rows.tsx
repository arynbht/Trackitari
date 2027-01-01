import type { CSSProperties } from "react";
import type { CreditRow } from "@/data/credits";
import type { InvoiceRow } from "@/data/invoices";
import { formatMoney } from "@/domain/money";
import { Link } from "@/ui/link";
import { invoiceName, standing } from "./money-words";
import s from "./money.module.css";

/** Every row is its own grid, so they are all told how wide the longest number is. */
function numberWidth(numbers: string[]): CSSProperties {
  return { "--number": `${Math.max(...numbers.map((number) => number.length))}ch` } as CSSProperties;
}

/** The newest first. */
export function CreditRows({ credits }: { credits: CreditRow[] }) {
  return (
    <ul className={s.invoices} style={numberWidth(credits.map((credit) => credit.printedNumber))}>
      {credits.map((credit) => (
        <li key={credit.id}>
          <Link href={`/money/credits/${credit.id}`} className={s.invoice}>
            <span className={s.number}>{credit.printedNumber}</span>
            <span className={s.client}>{credit.client.name}</span>
            <span className={s.standing}>{credit.canceled ? "Canceled" : `Off ${credit.creditFor}`}</span>
            <b className={s.amount}>{formatMoney(credit.totalCents, credit.currency)}</b>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function InvoiceRows({ invoices, today }: { invoices: InvoiceRow[]; today: string }) {
  return (
    <ul className={s.invoices} style={numberWidth(invoices.map((invoice) => invoiceName(invoice.printedNumber)))}>
      {invoices.map((invoice) => (
        <li key={invoice.id}>
          <Link href={`/money/${invoice.id}`} className={s.invoice}>
            <span className={s.number}>{invoiceName(invoice.printedNumber)}</span>
            <span className={s.client}>{invoice.client.name}</span>
            <span className={invoice.state === "late" ? s.late : s.standing}>{standing(invoice, today)}</span>
            <b className={s.amount}>{formatMoney(invoice.totalCents, invoice.currency)}</b>
          </Link>
        </li>
      ))}
    </ul>
  );
}
