"use client";

import { useState } from "react";
import { whyLocked } from "@/domain/locked";
import { formatMinutes } from "@/domain/time";
import type { LogRow } from "@/server/time-log";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { SelectField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { useAddTime } from "../../_time/add-time";
import { ProjectSelect } from "../../_time/project-select";
import { changeChosen } from "./actions";
import styles from "./log.module.css";

type Change = Parameters<typeof changeChosen>[0]["change"];
type Window = "project" | "task" | "delete";

const TITLES: Record<Window, string> = {
  project: "Move to a project",
  task: "Set the task",
  delete: "Delete this time?",
};

type Props = {
  chosen: LogRow[];
  /** ", $406.25", or nothing for a member. */
  worth: string;
  onChoose: (rows: LogRow[]) => void;
  onDone: (words: string) => void;
};

/** What can be done to every chosen entry at once. All of them change, or none do. */
export function ChosenBar({ chosen, worth, onChoose, onDone }: Props) {
  const [window, setWindow] = useState<Window | null>(null);
  const { run, busy, error, setError } = useAction();
  const minutes = formatMinutes(chosen.reduce((sum, { block }) => sum + block.minutes, 0));
  const count = chosen.length === 1 ? "1 entry" : `${chosen.length} entries`;
  const locked = chosen.filter(({ block }) => whyLocked(block));

  const change = (what: Change, done: string) =>
    run(
      () => changeChosen({ ids: chosen.map(({ block }) => block.id), change: what }),
      () => onDone(`${count} ${done}.`),
    );
  const open = (which: Window | null) => {
    setError(null);
    setWindow(which);
  };

  return (
    <div className={`field ${styles.bar}`}>
      <b>
        {chosen.length} chosen, {minutes}
        {worth}
      </b>
      {locked.length ? (
        <>
          <span>{lockedWords(locked.length, chosen.length)}</span>
          <Button look="text" onClick={() => onChoose(chosen.filter((row) => !locked.includes(row)))}>
            Leave {locked.length === 1 ? "it" : "them"} out
          </Button>
        </>
      ) : (
        <>
          <Button look="text" onClick={() => open("project")}>
            Move to a project
          </Button>
          <Button look="text" onClick={() => open("task")}>
            Set the task
          </Button>
          {chosen.some(({ block }) => !block.billable) ? (
            <Button look="text" disabled={busy} onClick={() => change({ kind: "billable", billable: true }, "changed")}>
              Make billable
            </Button>
          ) : null}
          {chosen.some(({ block }) => block.billable) ? (
            <Button
              look="text"
              disabled={busy}
              onClick={() => change({ kind: "billable", billable: false }, "changed")}
            >
              Make not billable
            </Button>
          ) : null}
          <Button look="text" onClick={() => open("delete")}>
            Delete
          </Button>
        </>
      )}
      <Button look="text" onClick={() => onChoose([])}>
        Clear
      </Button>
      {window ? null : <Problem>{error}</Problem>}
      <Dialog open={window !== null} onClose={() => open(null)} title={window ? TITLES[window] : ""}>
        <div className={styles.form}>
          {window === "project" ? (
            <MoveForm busy={busy} onMove={(projectId) => change({ kind: "project", projectId }, "moved")} />
          ) : null}
          {window === "task" ? (
            <TaskForm chosen={chosen} busy={busy} onSet={(taskId) => change({ kind: "task", taskId }, "changed")} />
          ) : null}
          {window === "delete" ? (
            <>
              <p>
                {count}, {minutes} in all, will be gone. This can&apos;t be undone.
              </p>
              <div>
                <Button look="main" disabled={busy} onClick={() => change({ kind: "delete" }, "deleted")}>
                  Delete {count}
                </Button>
              </div>
            </>
          ) : null}
          <Problem>{error}</Problem>
        </div>
      </Dialog>
    </div>
  );
}

const lockedWords = (locked: number, all: number) => {
  if (locked === all) return `${all === 1 ? "It is" : "They are"} on an invoice or approved, so nothing can change.`;
  return `${locked} of them ${locked === 1 ? "is" : "are"} on an invoice or approved, and can't change.`;
};

function MoveForm({ busy, onMove }: { busy: boolean; onMove: (projectId: string) => void }) {
  const { projects } = useAddTime();
  const [projectId, setProjectId] = useState("");
  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        onMove(projectId);
      }}
    >
      <ProjectSelect projects={projects} value={projectId} onChange={setProjectId} />
      <p>The time takes the new project&apos;s rate, and leaves the task it was on.</p>
      <div>
        <Button look="main" type="submit" disabled={busy}>
          Move it
        </Button>
      </div>
    </form>
  );
}

function TaskForm({
  chosen,
  busy,
  onSet,
}: {
  chosen: LogRow[];
  busy: boolean;
  onSet: (taskId: string | null) => void;
}) {
  const { projects } = useAddTime();
  const [taskId, setTaskId] = useState("");
  const [first] = chosen;
  if (chosen.some(({ block }) => block.projectId !== first?.block.projectId)) {
    return <p>These are on more than one project, and a task belongs to one. Choose time from a single project.</p>;
  }
  const tasks = projects.find(({ id }) => id === first?.block.projectId)?.tasks ?? [];
  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        onSet(taskId || null);
      }}
    >
      <SelectField
        label={`Task in ${first?.block.projectName}`}
        value={taskId}
        onChange={(event) => setTaskId(event.target.value)}
        hint={tasks.length ? null : "This project has no unfinished tasks."}
      >
        <option value="">No task</option>
        {tasks.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </SelectField>
      <div>
        <Button look="main" type="submit" disabled={busy}>
          Set the task
        </Button>
      </div>
    </form>
  );
}
