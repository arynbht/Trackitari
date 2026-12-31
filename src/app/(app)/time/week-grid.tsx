"use client";

import { useState } from "react";
import type { Block } from "@/domain/day";
import { whyLocked } from "@/domain/locked";
import { formatMoney } from "@/domain/money";
import { formatClock, formatDate, formatMinutes } from "@/domain/time";
import type { Cell, ProjectWeek, Week } from "@/domain/week";
import type { TimeProject } from "@/server/time";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Problem } from "@/ui/notice";
import { reach, UNREACHED, useAddTime } from "../_time/add-time";
import { setLength } from "../_time/actions";
import { EntryDialog, type Editing } from "../_time/entry-dialog";
import { ProjectSelect } from "../_time/project-select";
import styles from "./week-grid.module.css";
import { WeekTable } from "./week-table";
import { cellName, ProjectName, weekday } from "./week-words";

type Listing = { title: string; date: string; blocks: Block[] };

type ViewProps = {
  week: Week;
  today: string;
  currency: string;
  showMoney: boolean;
  onOpen: (row: ProjectWeek, cell: Cell) => void;
  onAdd: (date: string) => void;
};

function clockTimes({ kind, start, minutes }: Block) {
  if (start === null) return "No set time";
  const until = kind === "running" ? "now" : formatClock(start + minutes, true);
  return `${formatClock(start, true)} to ${until}`;
}

/** A project with nothing on it this week yet, as a row to type into. */
const emptyRow = ({ id, name, clientName, color }: TimeProject, week: Week): ProjectWeek => ({
  projectId: id,
  projectName: name,
  clientName,
  color,
  cells: week.days.map(({ date }) => ({ date, minutes: 0, blocks: [] })),
  minutes: 0,
  cents: 0,
});

/** The week by project and day. A wide screen gets a table to type into, a phone one list per day. */
export function WeekGrid({
  week,
  today,
  currency,
  showMoney,
}: {
  week: Week;
  today: string;
  currency: string;
  showMoney: boolean;
}) {
  const { projects, addTime } = useAddTime();
  const [listing, setListing] = useState<Listing | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [added, setAdded] = useState<TimeProject[]>([]);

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

  const onType = ({ projectId, clientName }: ProjectWeek, { date, blocks: [only] }: Cell, minutes: number) => {
    if (only) return changeLength(only.id, minutes);
    const draft = { projectId: projectId ?? "", minutes, start: null, note: "", taskId: null };
    if (projects.find(({ id }) => id === projectId)?.noteRequired) {
      setEditing({ kind: "new", date, draft });
      return null;
    }
    return addTime({ id: crypto.randomUUID(), clientName, entry: { ...draft, date } });
  };

  const rows = [
    ...week.rows,
    ...added.filter(({ id }) => !week.rows.some((row) => row.projectId === id)).map((p) => emptyRow(p, week)),
  ];
  const view = { week, today, currency, showMoney, onOpen, onAdd };
  const firstDay = week.days.some((day) => day.date === today) ? today : (week.days[0]?.date ?? today);
  const hasLocked = week.rows.some((row) => row.cells.some(({ blocks }) => blocks.some((block) => whyLocked(block))));

  return (
    <div className={styles.sheet}>
      {rows.length ? <WeekTable {...view} week={{ ...week, rows }} onType={onType} onProblem={setProblem} /> : null}
      {week.rows.length ? (
        <DayLists {...view} />
      ) : (
        <div className={`${styles.nothing} ${rows.length ? styles.phoneOnly : ""}`}>
          <p>Add the first piece of time and it shows up here.</p>
          <Button look="main" onClick={() => onAdd(firstDay)}>
            Add time
          </Button>
        </div>
      )}
      <Problem>{problem}</Problem>
      <div className={styles.under}>
        <AddRow
          projects={projects.filter(({ id }) => !rows.some((row) => row.projectId === id))}
          onAdd={(project) => setAdded([...added, project])}
        />
        {rows.length ? (
          <p>
            Type hours into any cell, such as 1:30, 1.5 or 90m. The arrow keys and Tab move between cells.
            {hasLocked ? " Quieter hours are on an invoice or approved, so they can't change." : ""}
          </p>
        ) : null}
      </div>
      <Dialog open={listing !== null} onClose={() => setListing(null)} title={listing?.title ?? ""}>
        <ul className={styles.entries}>
          {listing?.blocks.map((block) => (
            <li key={block.id}>
              <button type="button" onClick={() => edit(listing.date, block)}>
                <b>{block.note || block.task?.name || "No note"}</b>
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

async function changeLength(id: string, minutes: number) {
  const answer = await reach(() => setLength({ id, minutes }));
  return answer.reached ? answer.result : { ok: false as const, error: UNREACHED };
}

/** Gives a project a row to type into before it has any time this week. */
function AddRow({ projects, onAdd }: { projects: TimeProject[]; onAdd: (project: TimeProject) => void }) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState("");
  if (!projects.length) return null;
  return (
    <>
      <Button
        look="text"
        onClick={() => {
          setChosen("");
          setOpen(true);
        }}
      >
        Add a row
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Add a row">
        <form
          className={styles.addRow}
          onSubmit={(event) => {
            event.preventDefault();
            const project = projects.find(({ id }) => id === chosen);
            if (project) onAdd(project);
            setOpen(false);
          }}
        >
          <ProjectSelect projects={projects} value={chosen} onChange={setChosen} />
          <div>
            <Button look="main" type="submit">
              Add this row
            </Button>
          </div>
        </form>
      </Dialog>
    </>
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
                <b>{formatMinutes(row.minutes)}</b> {view.showMoney ? formatMoney(row.cents, view.currency) : null}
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
