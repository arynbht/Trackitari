import type { ReactNode } from "react";
import styles from "./notice.module.css";

/** What went wrong, read out as soon as it appears. Nothing is rendered without a message. */
export function Problem({ children }: { children: ReactNode }) {
  return children ? (
    <p role="alert" className={styles.problem}>
      {children}
    </p>
  ) : null;
}

/**
 * A page or list with nothing in it yet: one sentence, and the one next step.
 * @public
 */
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className={styles.empty}>
      <p>{children}</p>
      {action}
    </div>
  );
}
