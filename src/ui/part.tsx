import { useId, type ReactNode } from "react";
import styles from "./part.module.css";

type Props = { title: string; /** One line on what it is for. */ why?: ReactNode; children: ReactNode };

/** A band of a page: what it is on the left, and what can be done there beside it. */
export function Part({ title, why, children }: Props) {
  const id = useId();
  return (
    <section className={styles.part} aria-labelledby={id}>
      <div>
        <h2 id={id}>{title}</h2>
        {why ? <p>{why}</p> : null}
      </div>
      <div>{children}</div>
    </section>
  );
}

/** Rows inside a part, each with what it is, what it says now, and its one button. */
export const PartRows = ({ children }: { children: ReactNode }) => <ul className={styles.rows}>{children}</ul>;

type RowProps = { name: ReactNode; says: ReactNode; more?: ReactNode; children?: ReactNode };

export function PartRow({ name, says, more, children }: RowProps) {
  return (
    <li>
      <div>
        <b>{name}</b>
        <p>{says}</p>
        {more ? <small>{more}</small> : null}
      </div>
      {children}
    </li>
  );
}

/** The buttons under a part's rows or form. */
export const PartActs = ({ children }: { children: ReactNode }) => <div className={styles.acts}>{children}</div>;

/** Two fields beside each other, and one under the other on a phone. Give a field `wide` to fill the row. */
export const PartForm = ({ children }: { children: ReactNode }) => <div className={styles.form}>{children}</div>;
export const wide = styles.wide ?? "";
