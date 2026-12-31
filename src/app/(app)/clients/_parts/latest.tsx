"use client";

import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { formatMoney } from "@/domain/money";
import { formatClock, formatDate, formatMinutes } from "@/domain/time";
import type { LatestEntry, LatestTime, Standing } from "@/server/latest-time";
import { Button } from "@/ui/button";
import { EntryDialog, type Editing } from "../../_time/entry-dialog";
import styles from "./latest.module.css";
import parts from "./parts.module.css";
import { Section } from "./section";

type Props = {
  time: LatestTime;
  /** Where the whole list is. */
  log: Route;
  today: string;
  currency: string;
  /** A client's list says which project it was, and a project's when in the day. */
  of: "client" | "project";
  /** Someone who sees only their own time isn't told whose it is, or what it costs. */
  own: boolean;
  /** The project new time starts on, on that project's page. */
  projectId?: string;
};

export function Latest({ time, log, today, currency, of, own, projectId }: Props) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const looks = [styles.row, of === "client" ? (own ? styles.own : styles.client) : own ? styles.own : ""].join(" ");
  return (
    <Section
      title={own ? "Your latest time" : "Latest time"}
      action={
        <>
          <Button look="text" onClick={() => setEditing({ kind: "new", date: today, draft: { projectId } })}>
            Add time
          </Button>
          {time.count ? <Link href={log}>See all {time.count} in the log</Link> : null}
        </>
      }
    >
      {time.entries.length ? (
        <ul>
          {time.entries.map((entry) => (
            <li key={entry.block.id} className={looks}>
              <Entry
                entry={entry}
                currency={currency}
                of={of}
                own={own}
                onOpen={() => setEditing({ kind: "entry", date: entry.date, block: entry.block })}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className={parts.none}>No time yet.</p>
      )}
      <EntryDialog editing={editing} onClose={() => setEditing(null)} />
    </Section>
  );
}

type EntryProps = Pick<Props, "currency" | "of" | "own"> & { entry: LatestEntry; onOpen: () => void };

function Entry({ entry, currency, of, own, onOpen }: EntryProps) {
  const { block, date, who, cents, standing } = entry;
  const day = formatDate(date);
  const words = block.note || "No note";
  const when = <span>{spanOf(block)}</span>;
  const project = <span>{block.projectName}</span>;
  return (
    <>
      <span>{day}</span>
      {of === "project" && !own ? when : null}
      <div>
        <button type="button" className={styles.open} onClick={onOpen}>
          {words}
          <small>
            {day},{" "}
            {[of === "client" ? block.projectName : null, own ? null : who].filter(Boolean).join(", ") || spanOf(block)}
          </small>
        </button>
      </div>
      {of === "client" ? project : <span>{block.source}</span>}
      {own ? <span>{of === "client" ? block.source : spanOf(block)}</span> : <span>{who}</span>}
      <b>{formatMinutes(block.minutes)}</b>
      {cents === null ? null : <b className={styles.money}>{block.billable ? formatMoney(cents, currency) : ""}</b>}
      {of === "client" && standing ? (
        <span className={styles.standing} data-kind={standing.kind}>
          {sayStanding(standing)}
        </span>
      ) : null}
    </>
  );
}

const spanOf = ({ start, minutes }: { start: number | null; minutes: number }) =>
  start === null ? "" : `${formatClock(start)} to ${formatClock(start + minutes)}`;

function sayStanding(standing: Standing): string {
  switch (standing.kind) {
    case "free":
      return "Not billable";
    case "waiting":
      return "To approve";
    case "open":
      return "Not billed yet";
    case "draft":
      return "On a draft";
    case "sent":
      return `On ${standing.number}`;
    case "paid":
      return "Paid";
  }
}
