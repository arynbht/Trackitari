import type { HistoryEvent } from "@/domain/history";
import { formatMoney } from "@/domain/money";
import { formatDate } from "@/domain/time";
import styles from "./history.module.css";

function didWhat(event: HistoryEvent, currency: string): string {
  switch (event.kind) {
    case "draft_made":
      return "made the draft";
    case "draft_changed":
      return "changed the draft";
    case "sent":
      return `sent it as ${event.number}`;
    case "received":
      return `recorded ${formatMoney(event.amountCents, currency)} received`;
    case "taken_back":
      return `recorded ${formatMoney(event.amountCents, currency)} taken back`;
    case "voided":
      return `voided it: ${event.reason}`;
  }
}

export function History({ events, currency }: { events: HistoryEvent[]; currency: string }) {
  return (
    <section className={styles.history}>
      <h2>History</h2>
      <ol>
        {events.map((event, i) => (
          <li key={i}>
            {formatDate(event.date)}, {event.by} {didWhat(event, currency)}
          </li>
        ))}
      </ol>
    </section>
  );
}
