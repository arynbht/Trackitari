import type { Route } from "next";
import Link from "next/link";
import { formatMoney } from "@/domain/money";
import type { InvoiceRow } from "@/server/invoices";
import styles from "./invoice-rows.module.css";
import { standing } from "./words";

/** Invoices and credits as rows that open. `named` is off where every invoice is the same client's. */
export function InvoiceRows({
  invoices,
  today,
  named = true,
}: {
  invoices: InvoiceRow[];
  today: string;
  named?: boolean;
}) {
  return (
    <ul>
      {invoices.map((invoice) => (
        <Invoice key={invoice.id} invoice={invoice} today={today} named={named} />
      ))}
    </ul>
  );
}

function Invoice({ invoice, today, named }: { invoice: InvoiceRow; today: string; named: boolean }) {
  const { status, balanceCents, totalCents, currency } = invoice;
  const partly = balanceCents !== totalCents && balanceCents > 0;
  return (
    <li>
      <Link href={`/money/${invoice.id}` as Route} className={styles.row} data-status={status}>
        <i style={{ background: `var(--${invoice.color})` }} />
        <span className={styles.client}>{named ? invoice.clientName : (invoice.number ?? "Draft")}</span>
        <span className={styles.number}>{named ? (invoice.number ?? "Draft") : ""}</span>
        <span className={styles.standing}>{standing(invoice, today)}</span>
        <span className={styles.left}>{partly ? `${formatMoney(balanceCents, currency)} left` : ""}</span>
        <b>{formatMoney(status === "credit" ? -totalCents : totalCents, currency)}</b>
      </Link>
    </li>
  );
}
