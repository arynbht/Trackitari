import type { ReactNode } from "react";
import styles from "./parts.module.css";

/** One heading with what can be done there at its right, and what it is about under it. */
export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className={styles.head}>
        <h2>{title}</h2>
        {action ? <div className={styles.tools}>{action}</div> : null}
      </div>
      {children}
    </section>
  );
}

/** A fact and what it is. One that is null isn't shown. */
export type Fact = [label: string, value: ReactNode] | null;

export function Facts({ facts }: { facts: Fact[] }) {
  return (
    <dl className={styles.facts}>
      {facts.map((fact) =>
        fact ? (
          <div key={fact[0]} style={{ display: "contents" }}>
            <dt>{fact[0]}</dt>
            <dd>{fact[1]}</dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}
