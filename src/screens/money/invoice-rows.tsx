import type { InvoiceRow } from "@/data/invoices";
import { formatMoney } from "@/domain/money";
import { Link } from "@/ui/link";
import { invoiceName, standing } from "./money-words";
import s from "./money.module.css";

export function InvoiceRows({ invoices, today }: { invoices: InvoiceRow[]; today: string }) {
  return (
    <ul className={s.invoices}>
      {invoices.map((invoice) => (
        <li key={invoice.id}>
          <Link href={`/money/${invoice.id}`} className={s.invoice}>
            <span className={s.number}>{invoiceName(invoice.number)}</span>
            <span className={s.client}>{invoice.client.name}</span>
            <span className={invoice.state === "late" ? s.late : s.standing}>{standing(invoice, today)}</span>
            <b className={s.amount}>{formatMoney(invoice.totalCents, invoice.currency)}</b>
          </Link>
        </li>
      ))}
    </ul>
  );
}
