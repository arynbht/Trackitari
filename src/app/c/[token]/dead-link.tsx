import styles from "./client.module.css";

/** A link that is wrong, turned off or over a year old. It says the same for all three, on purpose. */
export function DeadLink() {
  return (
    <main className={`field ${styles.dead}`}>
      <h1>This link doesn&apos;t work any more.</h1>
      <p>Ask whoever sent it to you for a new one. Nothing you have paid is lost.</p>
    </main>
  );
}
