import { formatMoney } from "@/domain/money";
import type { LateInvoice, Unbilled } from "@/server/unbilled";
import { DraftButton } from "../money/draft-button";
import styles from "./unbilled.module.css";

/** Work that is done and on no invoice, and invoices past their date. */
export function UnbilledList({ rows, late, currency }: { rows: Unbilled[]; late: LateInvoice[]; currency: string }) {
  const most = Math.max(1, ...rows.map((row) => row.cents));
  return (
    <>
      {rows.length ? (
        <ul className={styles.rows}>
          {rows.map((row) => (
            <li key={row.clientId}>
              <span>{row.clientName}</span>
              <span className={styles.track}>
                <i style={{ width: `${(row.cents / most) * 94}%`, background: `var(--${row.color})` }} />
              </span>
              <b>{formatMoney(row.cents, currency)}</b>
              <DraftButton clientId={row.clientId} clientName={row.clientName} look="text">
                Draft
              </DraftButton>
            </li>
          ))}
        </ul>
      ) : (
        <p>Everything you have finished is on an invoice.</p>
      )}
      {late.slice(0, 3).map((invoice) => (
        <p key={invoice.invoiceId} className={styles.late}>
          <b>
            {invoice.clientName} is {invoice.days} {invoice.days === 1 ? "day" : "days"} late
          </b>{" "}
          on {formatMoney(invoice.balanceCents, currency)}.
        </p>
      ))}
    </>
  );
}
