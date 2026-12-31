"use client";

import Link from "next/link";
import { clockSpan } from "@/domain/clock-span";
import { STATE_NAMES } from "@/domain/log-state";
import { formatDate, formatMinutes } from "@/domain/time";
import type { LogRow } from "@/server/time-log";
import { LogNote } from "./log-note";
import styles from "./log.module.css";

type Props = {
  row: LogRow;
  date: string;
  chosen: boolean;
  onChoose: () => void;
  onOpen: () => void;
  /** Null for a member, who isn't shown amounts. */
  amount: string | null;
  showWho: boolean;
};

export function LogEntry({ row, date, chosen, onChoose, onOpen, amount, showWho }: Props) {
  const { block, from, who, state, invoiceId } = row;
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
      {showWho ? <span className={styles.who}>{who}</span> : null}
      <button type="button" className={styles.length} aria-label={`Open ${name}`} onClick={onOpen}>
        {length}
      </button>
      {amount === null ? null : <span className={styles.amount}>{amount}</span>}
      <span className={`${styles.state} ${styles[state] ?? ""}`}>
        {invoiceId ? <Link href={`/money/${invoiceId}`}>{STATE_NAMES[state]}</Link> : STATE_NAMES[state]}
      </span>
    </li>
  );
}
