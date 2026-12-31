import type { ReactNode } from "react";
import styles from "./page-top.module.css";
import { TopBar, type Place } from "./top-bar";

type Props = {
  here: Place;
  /** Sits at the right end of the navigation bar. */
  bar?: ReactNode;
  /** A plain sentence with the page's one number in it, such as "$4,268.50 is not billed yet." */
  title: ReactNode;
  /** The part of the sentence that needs attention. It gets its own line, in yellow. */
  attention?: ReactNode;
  /** What sits at the right end of the headline: at most one main action. */
  action?: ReactNode;
  /** What stands on the bottom edge of the dark field. */
  children?: ReactNode;
};

/** The dark field every page starts with: navigation, a headline, and optionally a picture. */
export function PageTop({ here, bar, title, attention, action, children }: Props) {
  return (
    <div className={`field ${styles.top}`}>
      <TopBar here={here}>{bar}</TopBar>
      <div className={styles.say}>
        <h1 className={styles.title}>
          <span>{title}</span>
          {attention ? <span className={styles.attention}>{attention}</span> : null}
        </h1>
        {action}
      </div>
      {children}
    </div>
  );
}
