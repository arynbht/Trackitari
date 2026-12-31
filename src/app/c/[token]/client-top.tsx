import type { ReactNode } from "react";
import styles from "./client.module.css";

type Props = { from: string; to: string; title: string; attention?: string; children?: ReactNode };

/** The dark field at the top of a client's page: whose page it is, what is owed, and the one thing to do. */
export function ClientTop({ from, to, title, attention, children }: Props) {
  return (
    <div className={`field ${styles.top}`}>
      <header>
        <b>{from}</b>
        <span>For {to}</span>
      </header>
      <div className={styles.say}>
        <h1>
          {title}
          {attention ? <span>{attention}</span> : null}
        </h1>
        {children}
      </div>
    </div>
  );
}
