import { Link } from "@/ui/link";
import { useState } from "react";
import { formatMoney } from "@/domain/money";
import { formatDate, formatMinutes } from "@/domain/time";
import type { TaskRow } from "@/data/tasks";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import parts from "../clients/parts.module.css";
import { Section } from "../clients/section";
import { finishTask, moveTask } from "./actions";
import styles from "./project.module.css";
import { TaskForm } from "./task-form";

/** A task with the day it was finished, where the reader is. */
export type TaskLine = Omit<TaskRow, "doneAt"> & { doneOn: string | null };

type Props = {
  projectId: string;
  tasks: TaskLine[];
  currency: string;
  /** The time log, showing this project. */
  log: string;
};

/** How many finished tasks stay in sight. */
const FEW = 3;

export function Tasks({ projectId, tasks, currency, log }: Props) {
  const [open, setOpen] = useState<{ task: TaskLine | null } | null>(null);
  const [ordering, setOrdering] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const { run, busy, error } = useAction();
  const finished = tasks.filter((task) => task.doneOn).length;
  const folded = finished > FEW && !showAll && !ordering;
  const shown = folded ? tasks.filter((task) => !task.doneOn) : tasks;
  const close = () => setOpen(null);

  return (
    <Section
      title="Tasks"
      action={
        <Tools
          onOrder={tasks.length > 1 ? () => setOrdering(!ordering) : null}
          ordering={ordering}
          onAdd={() => setOpen({ task: null })}
        />
      }
    >
      <Problem>{error}</Problem>
      {tasks.length ? null : (
        <p className={parts.none}>
          {"No tasks yet. Add the first with a guess at how long it takes, and this page can warn you in time."}
        </p>
      )}
      <ul>
        {shown.map((task, at) =>
          ordering ? (
            <PlacedTask
              key={task.id}
              name={task.name}
              first={at === 0}
              last={at === shown.length - 1}
              busy={busy}
              onMove={(by) => run(() => moveTask({ id: task.id, by }))}
            />
          ) : (
            <TaskItem
              key={task.id}
              task={task}
              currency={currency}
              log={`${log}&task=${task.id}`}
              busy={busy}
              run={run}
              onOpen={() => setOpen({ task })}
            />
          ),
        )}
      </ul>
      {finished > FEW && !ordering ? (
        <Button look="text" className={parts.more} onClick={() => setShowAll(!showAll)}>
          {showAll ? "Hide finished tasks" : `Show ${finished} finished tasks`}
        </Button>
      ) : null}
      <Dialog open={open !== null} onClose={close} title={open?.task ? "Change this task" : "Add a task"}>
        <TaskForm projectId={projectId} task={open?.task ?? null} onDone={close} />
      </Dialog>
    </Section>
  );
}

type ToolsProps = {
  /** Null when there is nothing to put in order. */
  onOrder: (() => void) | null;
  ordering: boolean;
  onAdd: () => void;
};

function Tools({ onOrder, ordering, onAdd }: ToolsProps) {
  return (
    <>
      {onOrder ? (
        <Button look="text" onClick={onOrder}>
          {ordering ? "Done" : "Change order"}
        </Button>
      ) : null}
      <Button look="text" onClick={onAdd}>
        Add a task
      </Button>
    </>
  );
}

type PlacedProps = { name: string; first: boolean; last: boolean; busy: boolean; onMove: (by: -1 | 1) => void };

function PlacedTask({ name, first, last, busy, onMove }: PlacedProps) {
  return (
    <li className={`${styles.task} ${styles.order}`}>
      <b>{name}</b>
      <Button look="text" aria-label={`Move ${name} up`} disabled={busy || first} onClick={() => onMove(-1)}>
        Move up
      </Button>
      <Button look="text" aria-label={`Move ${name} down`} disabled={busy || last} onClick={() => onMove(1)}>
        Move down
      </Button>
    </li>
  );
}

type ItemProps = {
  task: TaskLine;
  currency: string;
  log: string;
  busy: boolean;
  run: ReturnType<typeof useAction>["run"];
  onOpen: () => void;
};

function TaskItem({ task, currency, log, busy, run, onOpen }: ItemProps) {
  const { name, minutes, estimateMinutes, cents, doneOn } = task;
  const over = estimateMinutes !== null ? minutes - estimateMinutes : 0;
  return (
    <li className={[styles.task, doneOn ? styles.done : ""].join(" ")}>
      <label className={styles.tick}>
        <input
          type="checkbox"
          aria-label={`${name} is finished`}
          checked={doneOn !== null}
          disabled={busy}
          onChange={(event) => run(() => finishTask({ id: task.id, done: event.target.checked }))}
        />
      </label>
      <div className={styles.name}>
        <button type="button" onClick={onOpen}>
          {name}
        </button>
        <small>{standingOf(task)}</small>
      </div>
      <div className={styles.meter} data-over={over > 0 || undefined} aria-hidden="true">
        {estimateMinutes ? <i style={{ width: `${Math.min(100, (minutes / estimateMinutes) * 100)}%` }} /> : null}
      </div>
      <div className={styles.spent}>
        <Spent task={task} log={log} />
        {over > 0 ? <small className={styles.late}>{formatMinutes(over)} over</small> : null}
      </div>
      <div className={styles.cents}>{cents ? formatMoney(cents, currency) : ""}</div>
    </li>
  );
}

function Spent({ task: { minutes, estimateMinutes }, log }: { task: TaskLine; log: string }) {
  return (
    <>
      <b>{minutes ? <Link href={log}>{formatMinutes(minutes)}</Link> : formatMinutes(0)}</b>
      {estimateMinutes === null ? null : <span> of {formatMinutes(estimateMinutes)}</span>}
    </>
  );
}

function standingOf({ doneOn, minutes }: TaskLine): string {
  if (doneOn) return `Finished ${formatDate(doneOn)}`;
  return minutes ? "Started" : "Not started";
}
