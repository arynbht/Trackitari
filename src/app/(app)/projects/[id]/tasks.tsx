"use client";

import type { Route } from "next";
import Link from "next/link";
import { useOptimistic, useState } from "react";
import { formatMoney } from "@/domain/money";
import { formatDate, formatMinutes } from "@/domain/time";
import type { TaskRow } from "@/server/tasks";
import type { Teammate } from "@/server/teammates";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import parts from "../../clients/_parts/parts.module.css";
import { Section } from "../../clients/_parts/section";
import { finishTask, moveTask } from "../actions";
import styles from "./project.module.css";
import { TaskForm } from "./task-form";

/** A task with the day it was finished, where the reader is. */
export type TaskLine = Omit<TaskRow, "doneAt"> & { doneOn: string | null };

type Props = {
  projectId: string;
  tasks: TaskLine[];
  team: Teammate[];
  currency: string;
  canManage: boolean;
  /** The time log, showing this project. */
  log: string;
};

/** How many finished tasks stay in sight. */
const FEW = 3;

export function Tasks({ projectId, tasks, team, currency, canManage, log }: Props) {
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
        canManage ? (
          <Tools
            onOrder={tasks.length > 1 ? () => setOrdering(!ordering) : null}
            ordering={ordering}
            onAdd={() => setOpen({ task: null })}
          />
        ) : null
      }
    >
      <Problem>{error}</Problem>
      {tasks.length ? null : (
        <p className={parts.none}>
          {canManage
            ? "No tasks yet. Add the first with a guess at how long it takes, and this page can warn you in time."
            : "No tasks yet. An owner or a manager adds them."}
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
              onOpen={canManage ? () => setOpen({ task }) : null}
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
        <TaskForm projectId={projectId} task={open?.task ?? null} team={team} onDone={close} />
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
  /** Null for a member, who can't change what a task is. */
  onOpen: (() => void) | null;
};

function TaskItem({ task, currency, log, busy, run, onOpen }: ItemProps) {
  const { name, minutes, estimateMinutes, cents, doneOn } = task;
  const [done, setDone] = useOptimistic(doneOn !== null);
  const finish = (now: boolean) =>
    run(() => {
      setDone(now);
      return finishTask({ id: task.id, done: now });
    });
  const over = onOpen && estimateMinutes !== null ? minutes - estimateMinutes : 0;
  return (
    <li className={[styles.task, doneOn ? styles.done : "", onOpen ? "" : styles.own].join(" ")}>
      <label className={styles.tick}>
        <input
          type="checkbox"
          aria-label={`${name} is finished`}
          checked={done}
          disabled={busy || !task.canFinish}
          onChange={(event) => finish(event.target.checked)}
        />
      </label>
      <div className={styles.name}>
        {onOpen ? (
          <button type="button" onClick={onOpen}>
            {name}
          </button>
        ) : (
          <b>{name}</b>
        )}
        <small>{standingOf(task, onOpen !== null)}</small>
      </div>
      {onOpen ? (
        <div className={styles.meter} data-over={over > 0 || undefined} aria-hidden="true">
          {estimateMinutes ? <i style={{ width: `${Math.min(100, (minutes / estimateMinutes) * 100)}%` }} /> : null}
        </div>
      ) : null}
      <div className={styles.spent}>
        {onOpen ? <Spent task={task} log={log} /> : <OwnTime task={task} log={log} />}
        {over > 0 ? <small className={styles.late}>{formatMinutes(over)} over</small> : null}
      </div>
      {cents === null ? null : <div className={styles.cents}>{cents ? formatMoney(cents, currency) : ""}</div>}
    </li>
  );
}

function Spent({ task: { minutes, estimateMinutes }, log }: { task: TaskLine; log: string }) {
  return (
    <>
      <b>{minutes ? <Link href={log as Route}>{formatMinutes(minutes)}</Link> : formatMinutes(0)}</b>
      {estimateMinutes === null ? null : <span> of {formatMinutes(estimateMinutes)}</span>}
    </>
  );
}

/** A member sees only their own time, so it isn't set against what the whole task should take. */
function OwnTime({ task: { minutes, estimateMinutes }, log }: { task: TaskLine; log: string }) {
  return (
    <>
      {minutes ? <Link href={log as Route}>You logged {formatMinutes(minutes)}</Link> : null}
      {estimateMinutes === null ? null : <small>Planned at {formatMinutes(estimateMinutes)}</small>}
    </>
  );
}

/** A member can't see what others logged, so they aren't told that nobody started. */
function standingOf({ doneOn, who, minutes }: TaskLine, seesAll: boolean): string {
  if (doneOn) return `Finished ${formatDate(doneOn)}`;
  if (!seesAll) return who ? `${who} is on it` : "Nobody is on it yet";
  if (minutes) return who ? `${who} is on it` : "Started, with nobody on it";
  return who ? `${who}, not started` : "Not started, and nobody is on it";
}
