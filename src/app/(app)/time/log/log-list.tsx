"use client";

import { useState } from "react";
import { blockAmount } from "@/domain/day";
import { formatMoney } from "@/domain/money";
import { formatDate, formatMinutes } from "@/domain/time";
import type { LogDay, LogRow, LogTotals } from "@/server/time-log";
import { EntryDialog, type Editing } from "../../_time/entry-dialog";
import { ChosenBar } from "./chosen-bar";
import { LogEntry } from "./log-entry";
import styles from "./log.module.css";

type Props = {
  days: LogDay[];
  totals: LogTotals;
  currency: string;
  canManage: boolean;
  /** Whether more than one person's time can be here. */
  showWho: boolean;
};

/** The entries, day by day, and what can be done to the ones that are chosen. */
export function LogList({ days, totals, currency, canManage, showWho }: Props) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [editing, setEditing] = useState<Editing | null>(null);
  const [said, setSaid] = useState("");

  const rows = days.flatMap((day) => day.rows);
  // What was deleted, or no longer fits the view, can't stay chosen.
  const chosen = rows.filter((row) => ticked.has(row.block.id));
  const choose = (which: LogRow[]) => {
    setSaid("");
    setTicked(new Set(which.map((row) => row.block.id)));
  };
  const toggle = (row: LogRow) =>
    choose(ticked.has(row.block.id) ? chosen.filter((other) => other !== row) : [...chosen, row]);
  const money = (cents: number) => (canManage ? `, ${formatMoney(cents, currency)}` : "");
  const columns = `${canManage ? "" : styles.noMoney} ${showWho ? "" : styles.noWho}`;

  return (
    <div className={columns}>
      <div className={styles.slot}>
        {chosen.length ? (
          <ChosenBar
            chosen={chosen}
            worth={money(chosen.reduce((sum, { block }) => sum + blockAmount(block), 0))}
            onChoose={choose}
            onDone={(words) => {
              choose([]);
              setSaid(words);
            }}
          />
        ) : (
          <p className={styles.totals}>
            <b>
              {formatMinutes(totals.minutes)}
              {money(totals.cents)}
            </b>{" "}
            in {totals.entries === 1 ? "1 entry" : `${totals.entries.toLocaleString("en-US")} entries`}
          </p>
        )}
        <p role="status" className={styles.said}>
          {said}
        </p>
      </div>
      <div className={`${styles.grid} ${styles.head}`}>
        <input
          type="checkbox"
          aria-label="Choose all that are shown"
          checked={chosen.length === rows.length}
          ref={(box) => {
            if (box) box.indeterminate = chosen.length > 0 && chosen.length < rows.length;
          }}
          onChange={() => choose(chosen.length === rows.length ? [] : rows)}
        />
        <b>Newest first</b>
        <span>Client</span>
        <span>Project</span>
        <span>Note</span>
        <span>From</span>
        {showWho ? <span>Who</span> : null}
        <span className={styles.right}>Time</span>
        {canManage ? <span className={styles.right}>Amount</span> : null}
        <span className={styles.right}>State</span>
      </div>
      {days.map((day) => (
        <section key={day.date} aria-labelledby={`log-${day.date}`}>
          <h2 id={`log-${day.date}`} className={styles.day}>
            <span>{dayName(day.date, days[0]?.date ?? day.date)}</span>{" "}
            <span>
              {formatMinutes(day.minutes)}
              {money(day.cents)}
            </span>
          </h2>
          <ul>
            {day.rows.map((row) => (
              <LogEntry
                key={row.block.id}
                row={row}
                date={day.date}
                chosen={ticked.has(row.block.id)}
                onChoose={() => toggle(row)}
                onOpen={() => setEditing({ kind: "entry", date: day.date, block: row.block })}
                amount={canManage ? formatMoney(blockAmount(row.block), currency) : null}
                showWho={showWho}
              />
            ))}
          </ul>
        </section>
      ))}
      <EntryDialog editing={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

/** The year is said once the log goes back further than one. */
const dayName = (date: string, newest: string) =>
  date.slice(0, 4) === newest.slice(0, 4)
    ? formatDate(date, "long")
    : `${formatDate(date, "long")}, ${date.slice(0, 4)}`;
