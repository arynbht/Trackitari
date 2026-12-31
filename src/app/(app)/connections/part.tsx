import type { ReactNode } from "react";
import { formatMinutes } from "@/domain/time";
import styles from "./connections.module.css";

type Props = { title: string; minutes: number; children: ReactNode };

/** One thing that can fill in a day, with what it found this month beside its name. */
export function Part({ title, minutes, children }: Props) {
  return (
    <section className={styles.part}>
      <div>
        <h2>{title}</h2>
        <p className={styles.found}>{minutes ? `${formatMinutes(minutes)} this month` : "Nothing yet this month"}</p>
      </div>
      <div className={styles.body}>{children}</div>
    </section>
  );
}
