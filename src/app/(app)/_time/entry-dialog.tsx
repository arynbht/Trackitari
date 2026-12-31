"use client";

import { useEffect, useState } from "react";
import type { Block } from "@/domain/day";
import { hoursProblem, parseHours } from "@/domain/hours";
import { whyLocked } from "@/domain/locked";
import { formatMinutes } from "@/domain/time";
import type { TimeProject } from "@/server/time";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { SelectField, TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { projectChoices, removeEntry, saveEntry, start as startTimer } from "./actions";
import { useAddTime } from "./add-time";
import styles from "./entry-dialog.module.css";
import type { TypedTime } from "./kept-time";
import { ProjectSelect } from "./project-select";

/** New time that is partly filled in. With an `id`, it is time this device already kept. */
export type Draft = Partial<Omit<TypedTime, "date">> & { id?: string };

/** What the window is for: a new timer, new time on a day, or time that is already there. */
export type Editing =
  { kind: "timer" } | { kind: "new"; date: string; draft?: Draft } | { kind: "entry"; date: string; block: Block };

const TITLES = { timer: "Start a timer", new: "Add time", entry: "Change this time" };

const two = (n: number) => String(n).padStart(2, "0");
const toClock = (minutes: number | null) =>
  minutes === null ? "" : `${two(Math.floor(minutes / 60) % 24)}:${two(minutes % 60)}`;

/** The "09:30" of a time field as minutes after midnight. */
const fromClock = (text: string) => {
  const [hour, minute] = text.split(":").map(Number);
  return text ? (hour ?? 0) * 60 + (minute ?? 0) : null;
};

export function EntryDialog({ editing, onClose }: { editing: Editing | null; onClose: () => void }) {
  const locked = editing?.kind === "entry" ? whyLocked(editing.block) : null;
  return (
    <Dialog open={editing !== null} onClose={onClose} title={editing ? TITLES[editing.kind] : ""}>
      {locked ? <p>{locked}</p> : editing ? <EntryForm editing={editing} onDone={onClose} /> : null}
    </Dialog>
  );
}

/** The task time is on already. Undefined when the page didn't look it up, so it is left as it is. */
const taskOf = (block: Block) => (block.task === undefined ? undefined : (block.task?.id ?? null));

function startingWith(editing: Editing) {
  let values: { [K in keyof Draft]: Draft[K] | null } = { taskId: null };
  if (editing.kind === "new") values = { taskId: null, ...editing.draft };
  if (editing.kind === "entry") values = { ...editing.block, taskId: taskOf(editing.block) };
  return {
    projectId: values.projectId ?? "",
    taskId: values.taskId,
    note: values.note ?? "",
    date: editing.kind === "timer" ? "" : editing.date,
    from: toClock(values.start ?? null),
    length: values.minutes ? formatMinutes(values.minutes) : "",
  };
}

function EntryForm({ editing, onDone }: { editing: Editing; onDone: () => void }) {
  const block = editing.kind === "entry" ? editing.block : null;
  const [first] = useState(() => startingWith(editing));
  const [newId] = useState(() => (editing.kind === "new" && editing.draft?.id) || crypto.randomUUID());
  const projects = useProjects(block);
  const { addTime } = useAddTime();
  const [projectId, setProjectId] = useState(first.projectId);
  const [taskId, setTaskId] = useState(first.taskId);
  const [note, setNote] = useState(first.note);
  const [date, setDate] = useState(first.date);
  const [from, setFrom] = useState(first.from);
  const [length, setLength] = useState(first.length);
  const { run, busy, error, setError } = useAction();
  const project = projects.find(({ id }) => id === projectId);

  const save = () => {
    if (editing.kind === "timer") return run(() => startTimer({ projectId, note, taskId }), onDone);
    const minutes = parseHours(length);
    const wrong = hoursProblem(minutes);
    if (wrong || minutes === null) return setError(wrong);
    const entry = { projectId, note: note.trim(), date, start: fromClock(from), minutes };
    if (block) return run(() => saveEntry({ ...entry, id: block.id, taskId }), onDone);
    const clientName = project?.clientName ?? "";
    run(() => addTime({ id: newId, clientName, entry: { ...entry, taskId: taskId ?? null } }), onDone);
  };

  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <ProjectSelect
        projects={projects}
        value={projectId}
        onChange={(id) => {
          setProjectId(id);
          setTaskId(id === first.projectId ? first.taskId : null);
        }}
      />
      <TaskSelect project={project} block={block} value={taskId} onChange={setTaskId} />
      <TextField
        label="What you did"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={2000}
        required={project?.noteRequired && editing.kind !== "timer"}
        hint={noteHint(project, editing.kind)}
      />
      {editing.kind === "timer" ? null : (
        <div className={styles.when}>
          <TextField label="Day" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          <TextField label="Started" type="time" value={from} onChange={(e) => setFrom(e.target.value)} />
          <TextField
            label="Length"
            required
            placeholder="1:30"
            value={length}
            onChange={(e) => setLength(e.target.value)}
          />
        </div>
      )}
      {block?.kind === "running" ? <p className={styles.aside}>Saving stops the timer at this length.</p> : null}
      <Problem>{error}</Problem>
      <div className={styles.actions}>
        <Button look="main" type="submit" disabled={busy}>
          {editing.kind === "timer" ? "Start" : "Save"}
        </Button>
        {block ? (
          <Button look="text" disabled={busy} onClick={() => run(() => removeEntry(block.id), onDone)}>
            Delete this time
          </Button>
        ) : null}
      </div>
    </form>
  );
}

function noteHint(project: TimeProject | undefined, kind: Editing["kind"]): string {
  if (!project?.noteRequired) return "Your client reads this on the invoice.";
  return kind === "timer"
    ? `${project.clientName} wants a note on every entry. Add it before you stop the timer.`
    : `${project.clientName} wants a note on every entry, and reads it on the invoice.`;
}

/** The projects to choose from, with the one this time is on, even when that is archived. */
function useProjects(block: Block | null): TimeProject[] {
  const known = useAddTime().projects;
  const [found, setFound] = useState<TimeProject[] | null>(null);
  useEffect(() => {
    let open = true;
    projectChoices().then(
      (choices) => open && setFound(choices),
      // With no connection, the ones the page came with do.
      () => undefined,
    );
    return () => {
      open = false;
    };
  }, []);
  const projects = found ?? known;
  if (!block?.projectId || projects.some(({ id }) => id === block.projectId)) return projects;
  const { projectId, projectName, clientName, color } = block;
  return [
    ...projects,
    { id: projectId, name: projectName, clientId: "", clientName, color, noteRequired: false, tasks: [] },
  ];
}

type TaskProps = {
  project: TimeProject | undefined;
  block: Block | null;
  value: string | null | undefined;
  onChange: (id: string | null) => void;
};

/** The project's unfinished tasks, and the one this time is on already. Nothing when there are none. */
function TaskSelect({ project, block, value, onChange }: TaskProps) {
  const current = block?.projectId === project?.id ? block?.task : null;
  const tasks = project?.tasks ?? [];
  const finished = current && !tasks.some(({ id }) => id === current.id) ? current : null;
  if (!tasks.length && !finished) return null;
  return (
    <SelectField label="Task" value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{value === undefined ? "As it was" : "No task"}</option>
      {[...tasks, ...(finished ? [finished] : [])].map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </SelectField>
  );
}
