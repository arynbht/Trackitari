"use client";

import { useState } from "react";
import { formatMinutes } from "@/domain/time";
import type { Teammate } from "@/server/teammates";
import { Button } from "@/ui/button";
import { SelectField, TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { DeleteButton } from "../../clients/_parts/delete-button";
import parts from "../../clients/_parts/parts.module.css";
import { deleteTask, saveTask } from "../actions";
import type { TaskLine } from "./tasks";

type Props = { projectId: string; task: TaskLine | null; team: Teammate[]; onDone: () => void };

export function TaskForm({ projectId, task, team, onDone }: Props) {
  const [fields, setFields] = useState(() => ({
    name: task?.name ?? "",
    estimate: task?.estimateMinutes ? formatMinutes(task.estimateMinutes) : "",
    assignedTo: task?.assignedTo ?? "",
  }));
  const { run, busy, error } = useAction();
  const field = (name: keyof typeof fields) => ({
    value: fields[name],
    onChange: (event: { target: { value: string } }) => setFields({ ...fields, [name]: event.target.value }),
  });
  const left = task?.assignedTo && !team.some((person) => person.userId === task.assignedTo);

  return (
    <form
      className={parts.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        run(() => saveTask({ id: task?.id ?? null, projectId, ...fields }), onDone);
      }}
    >
      <TextField label="Task" required maxLength={200} {...field("name")} />
      <div className={parts.pair}>
        <TextField label="How long it should take" hint="In hours, such as 4 or 2:30." {...field("estimate")} />
        <SelectField label="Who is on it" {...field("assignedTo")}>
          <option value="">Nobody yet</option>
          {left ? <option value={task.assignedTo ?? ""}>{task.who}, who left</option> : null}
          {team.map(({ userId, name }) => (
            <option key={userId} value={userId}>
              {name}
            </option>
          ))}
        </SelectField>
      </div>
      <Problem>{error}</Problem>
      <div className={parts.ends}>
        <Button look="main" type="submit" disabled={busy}>
          {task ? "Save task" : "Add task"}
        </Button>
        {task ? (
          <DeleteButton
            what={task.name}
            warning={task.minutes ? `Its ${formatMinutes(task.minutes)} stays on the project, on no task.` : undefined}
            work={() => deleteTask(task.id)}
            onDone={onDone}
          />
        ) : null}
      </div>
    </form>
  );
}
