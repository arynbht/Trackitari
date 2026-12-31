import { clockSpan } from "@/domain/clock-span";
import { STATE_NAMES } from "@/domain/log-state";
import { formatDate, formatMinutes } from "@/domain/time";
import type { LogRow } from "@/data/time-log";
import { LogNote } from "./log-note";
import styles from "./log.module.css";

type Props = {
  row: LogRow;
  date: string;
  chosen: boolean;
  onChoose: () => void;
  onOpen: () => void;
  amount: string;
};

export function LogEntry({ row, date, chosen, onChoose, onOpen, amount }: Props) {
  const { block, from, state } = row;
  const length = formatMinutes(block.minutes);
  const name = `${length} for ${block.clientName} on ${formatDate(date)}`;
  return (
    <li className={`${styles.grid} ${styles.entry} ${chosen ? styles.chosen : ""}`}>
      <label className={styles.tick}>
        <input type="checkbox" aria-label={`Choose ${name}`} checked={chosen} onChange={onChoose} />
      </label>
      <span className={styles.when}>
        {block.start === null ? "No set time" : clockSpan(block.start, block.minutes)}
      </span>
      <span className={styles.client}>
        <i style={{ background: `var(--${block.color})` }} />
        <b>{block.clientName}</b>
      </span>
      <span className={styles.project} title={[block.projectName, block.task?.name].filter(Boolean).join(", ")}>
        {block.projectName}
        {block.task ? <small>, {block.task.name}</small> : null}
      </span>
      <LogNote block={block} name={name} />
      <span className={styles.from}>{from}</span>
      <button type="button" className={styles.length} aria-label={`Open ${name}`} onClick={onOpen}>
        {length}
      </button>
      <span className={styles.amount}>{amount}</span>
      <span className={`${styles.state} ${styles[state] ?? ""}`}>{STATE_NAMES[state]}</span>
    </li>
  );
}
