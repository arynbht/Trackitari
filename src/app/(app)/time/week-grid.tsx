"use client";

import Link from "next/link";
import { useState } from "react";
import type { Block } from "@/domain/day";
import { formatMoney } from "@/domain/money";
import { addDays, formatClock, formatDate, formatMinutes, weekStart } from "@/domain/time";
import type { Cell, ProjectWeek, Week } from "@/domain/week";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { EntryDialog, type Editing } from "../_time/entry-dialog";
import styles from "./week-grid.module.css";

type Listing = { title: string; date: string; blocks: Block[] };

type Actions = {
  onOpen: (row: ProjectWeek, cell: Cell) => void;
  onAdd: (date: string) => void;
};

type ViewProps = Actions & { week: Week; today: string; currency: string };

const weekday = (date: string) => formatDate(date, "long").split(",")[0];

const cellName = (row: ProjectWeek, date: string) => `${row.clientName}, ${row.projectName}, ${weekday(date)}`;

function clockTimes({ kind, start, minutes }: Block) {
  if (start === null) return "No set time";
  const until = kind === "running" ? "now" : formatClock(start + minutes, true);
  return `${formatClock(start, true)} to ${until}`;
}

export function WeekLinks({ monday, today }: { monday: string; today: string }) {
  const sunday = addDays(monday, 6);
  return (
    <nav className={styles.weeks} aria-label="Weeks">
      <Link href={`/time?week=${addDays(monday, -7)}`}>Previous week</Link>
      <span>
        {formatDate(monday)} to {formatDate(sunday)}
      </span>
      {monday < weekStart(today) ? (
        <Link href={`/time?week=${addDays(monday, 7)}`}>Next week</Link>
      ) : (
        <span role="link" aria-disabled="true">
          Next week
        </span>
      )}
    </nav>
  );
}

/** The week by project and day. A wide screen gets a table, a phone one list per day. */
export function WeekGrid({ week, today, currency }: { week: Week; today: string; currency: string }) {
  const [listing, setListing] = useState<Listing | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);

  const edit = (date: string, block: Block) => {
    setListing(null);
    setEditing({ kind: "entry", date, block });
  };
  const onAdd = (date: string) => setEditing({ kind: "new", date });
  const onOpen = (row: ProjectWeek, { date, blocks }: Cell) => {
    const [only, ...more] = blocks;
    if (!only) onAdd(date);
    else if (more.length) setListing({ title: cellName(row, date), date, blocks });
    else edit(date, only);
  };
  const view = { week, today, currency, onOpen, onAdd };
  const firstDay = week.days.some((day) => day.date === today) ? today : (week.days[0]?.date ?? today);

  return (
    <div className={styles.sheet}>
      {week.rows.length ? (
        <>
          <Table {...view} />
          <DayLists {...view} />
        </>
      ) : (
        <div className={styles.nothing}>
          <p>Add the first piece of time and it shows up here.</p>
          <Button look="main" onClick={() => onAdd(firstDay)}>
            Add time
          </Button>
        </div>
      )}
      <Dialog open={listing !== null} onClose={() => setListing(null)} title={listing?.title ?? ""}>
        <ul className={styles.entries}>
          {listing?.blocks.map((block) => (
            <li key={block.id}>
              <button type="button" onClick={() => edit(listing.date, block)}>
                <b>{block.note || "No note"}</b>
                <span>{clockTimes(block)}</span>
                <b>{formatMinutes(block.minutes)}</b>
              </button>
            </li>
          ))}
        </ul>
      </Dialog>
      <EntryDialog editing={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function ProjectName({ row }: { row: ProjectWeek }) {
  return (
    <span className={styles.project}>
      <i style={{ background: `var(--${row.color})` }} />
      <b>{row.clientName}</b> <span>{row.projectName}</span>
    </span>
  );
}

function Table({ week, today, currency, onOpen }: ViewProps) {
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th scope="col">Project</th>
          {week.days.map(({ date }) => (
            <th key={date} scope="col" aria-current={date === today ? "date" : undefined}>
              {formatDate(date, "weekday")} {Number(date.slice(8))}
            </th>
          ))}
          <th scope="col">Total</th>
          <th scope="col">Amount</th>
        </tr>
      </thead>
      <tbody>
        {week.rows.map((row) => (
          <tr key={row.projectId}>
            <th scope="row">
              <ProjectName row={row} />
            </th>
            {row.cells.map((cell) => (
              <td key={cell.date} className={cell.date === today ? styles.today : undefined}>
                {cell.minutes || cell.date <= today ? (
                  <button
                    type="button"
                    className={cell.minutes ? styles.time : styles.add}
                    aria-label={`${cellName(row, cell.date)}, ${cell.minutes ? formatMinutes(cell.minutes) : "add time"}`}
                    onClick={() => onOpen(row, cell)}
                  >
                    {cell.minutes ? formatMinutes(cell.minutes) : "Add"}
                  </button>
                ) : null}
              </td>
            ))}
            <td className={styles.total}>{formatMinutes(row.minutes)}</td>
            <td className={styles.total}>{formatMoney(row.cents, currency)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row">All projects</th>
          {week.days.map(({ date, minutes }) => (
            <td key={date} className={date === today ? styles.today : undefined}>
              {minutes ? formatMinutes(minutes) : ""}
            </td>
          ))}
          <td>{formatMinutes(week.minutes)}</td>
          <td>{formatMoney(week.cents, currency)}</td>
        </tr>
      </tfoot>
    </table>
  );
}

function DayLists(view: ViewProps) {
  const shown = view.week.days.filter((day) => day.date <= view.today || day.minutes);
  return (
    <div className={styles.days}>
      {shown.map((day) => (
        <DayList key={day.date} {...view} date={day.date} minutes={day.minutes} />
      ))}
      <section>
        <h2 className={styles.heading}>By project</h2>
        <ul>
          {view.week.rows.map((row) => (
            <li key={row.projectId} className={styles.row}>
              <ProjectName row={row} />
              <span className={styles.sum}>
                <b>{formatMinutes(row.minutes)}</b> {formatMoney(row.cents, view.currency)}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function DayList({ week, today, date, minutes, onOpen, onAdd }: ViewProps & { date: string; minutes: number }) {
  const worked = week.rows.flatMap((row) =>
    row.cells.filter((cell) => cell.date === date && cell.minutes).map((cell) => ({ row, cell })),
  );
  const id = `day-${date}`;
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className={styles.heading}>
        <span>{formatDate(date, "long")}</span> <span>{minutes ? formatMinutes(minutes) : ""}</span>
      </h2>
      <ul>
        {worked.map(({ row, cell }) => (
          <li key={row.projectId}>
            <button
              type="button"
              className={styles.row}
              aria-label={`${cellName(row, date)}, ${formatMinutes(cell.minutes)}`}
              onClick={() => onOpen(row, cell)}
            >
              <ProjectName row={row} />
              <b>{formatMinutes(cell.minutes)}</b>
            </button>
          </li>
        ))}
      </ul>
      {date <= today ? (
        <Button look="text" aria-label={`Add time on ${weekday(date)}`} onClick={() => onAdd(date)}>
          Add time
        </Button>
      ) : null}
    </section>
  );
}
