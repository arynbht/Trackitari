import { Link } from "@/ui/link";
import { useState } from "react";
import { formatMoney } from "@/domain/money";
import { formatClock, formatDate, formatMinutes } from "@/domain/time";
import type { LatestEntry, LatestTime, Standing } from "@/data/latest-time";
import { Button } from "@/ui/button";
import { EntryDialog, type Editing } from "@/screens/time/entry-dialog";
import styles from "./latest.module.css";
import parts from "./parts.module.css";
import { Section } from "./section";

const STANDING: Record<Standing, string> = {
  free: "Not billable",
  open: "Not billed yet",
  billed: "On an invoice",
};

type Props = {
  time: LatestTime;
  /** Where the whole list is. */
  log: string;
  today: string;
  currency: string;
  /** A client's list says which project it was, and a project's when in the day. */
  of: "client" | "project";
  /** The project new time starts on, on that project's page. */
  projectId?: string;
};

export function Latest({ time, log, today, currency, of, projectId }: Props) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const looks = [styles.row, of === "client" ? styles.client : ""].join(" ");
  return (
    <Section
      title={"Latest time"}
      action={
        <>
          <Button look="text" onClick={() => setEditing({ kind: "new", date: today, draft: { projectId } })}>
            Add time
          </Button>
          {time.count ? (
            <Link href={log}>{time.count === 1 ? "See it in the log" : `See all ${time.count} in the log`}</Link>
          ) : null}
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

type EntryProps = Pick<Props, "currency" | "of"> & { entry: LatestEntry; onOpen: () => void };

function Entry({ entry, currency, of, onOpen }: EntryProps) {
  const { block, date, cents, standing } = entry;
  const day = formatDate(date);
  const words = block.note || "No note";
  const when = <span>{spanOf(block)}</span>;
  const project = <span>{block.projectName}</span>;
  return (
    <>
      <span>{day}</span>
      {of === "project" ? when : null}
      <div>
        <button type="button" className={styles.open} onClick={onOpen}>
          {words}
          <small>
            {day}, {(of === "client" ? block.projectName : "") || spanOf(block)}
          </small>
        </button>
      </div>
      {of === "client" ? project : <span>{standing === "billed" ? STANDING.billed : block.source}</span>}
      {of === "client" ? <span>{block.source}</span> : null}
      <b>{formatMinutes(block.minutes)}</b>
      <b className={styles.money}>{block.billable ? formatMoney(cents, currency) : ""}</b>
      {of === "client" ? (
        <span className={styles.standing} data-kind={standing}>
          {STANDING[standing]}
        </span>
      ) : null}
    </>
  );
}

const spanOf = ({ start, minutes }: { start: number | null; minutes: number }) =>
  start === null ? "" : `${formatClock(start)} to ${formatClock(start + minutes)}`;
