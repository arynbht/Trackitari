import { formatMoney } from "@/domain/money";
import type { Unbilled } from "@/data/unbilled";
import styles from "./unbilled.module.css";

/** Work that is done and hasn't been billed. */
export function UnbilledList({ rows, currency }: { rows: Unbilled[]; currency: string }) {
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
            </li>
          ))}
        </ul>
      ) : (
        <p>Nothing yet. Finished time you charge for is added up here.</p>
      )}
    </>
  );
}
