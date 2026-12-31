import styles from "./cant-open.module.css";

/** The one page there is when the data can't be opened. Closing the window quits the app. */
export function CantOpen({ reason }: { reason: string }) {
  return (
    <main className={styles.page} role="alert">
      <h1>Your data couldn’t be opened.</h1>
      <p>{reason}</p>
      <p>Nothing was deleted. Close this window and open Trackitari again.</p>
    </main>
  );
}
