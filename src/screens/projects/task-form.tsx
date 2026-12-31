import { useState } from "react";
import { formatMinutes } from "@/domain/time";
import { Button } from "@/ui/button";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { DeleteButton } from "../clients/delete-button";
import parts from "../clients/parts.module.css";
import { deleteTask, saveTask } from "./actions";
import type { TaskLine } from "./tasks";

type Props = { projectId: string; task: TaskLine | null; onDone: () => void };

export function TaskForm({ projectId, task, onDone }: Props) {
  const [fields, setFields] = useState(() => ({
    name: task?.name ?? "",
    estimate: task?.estimateMinutes ? formatMinutes(task.estimateMinutes) : "",
  }));
  const { run, busy, error } = useAction();
  const field = (name: keyof typeof fields) => ({
    value: fields[name],
    onChange: (event: { target: { value: string } }) => setFields({ ...fields, [name]: event.target.value }),
  });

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
      <TextField label="How long it should take" hint="In hours, such as 4 or 2:30." {...field("estimate")} />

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
