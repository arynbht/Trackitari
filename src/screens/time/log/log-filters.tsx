import { useEffect, useRef, useState, type ReactNode } from "react";
import { daysName, SPAN_NAMES, writeView, type LogView, type Span } from "@/domain/log-view";
import type { LogChoices } from "@/data/time-log";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { TextField } from "@/ui/field";
import { go } from "@/ui/route";
import { EntryDialog, type Editing } from "../entry-dialog";
import styles from "./log-filters.module.css";

/** Narrows the log. Every choice goes in the address, so it can be saved. */
export function LogFilters({ view, choices, today }: { view: LogView; choices: LogChoices; today: string }) {
  const [choosingDays, setChoosingDays] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const narrow = (change: Partial<LogView>) => go(`/time/log?${writeView({ ...view, ...change })}`);

  const projects = choices.projects.filter((project) => !view.client || project.clientId === view.client);
  const tasks = choices.tasks.filter(({ projectId }) =>
    view.project ? projectId === view.project : projects.some(({ id }) => id === projectId),
  );

  return (
    <div className={styles.filters} role="search" aria-label="Narrow the log">
      <Words find={view.find} onFind={(find) => narrow({ find })} />
      <Pick
        label="Client"
        every="Every client"
        value={view.client}
        onChange={(client) => narrow({ client, project: null, task: null })}
      >
        {options(choices.clients)}
      </Pick>
      <Pick
        label="Project"
        every="Every project"
        value={view.project}
        onChange={(project) => narrow({ project, task: null })}
      >
        {view.client ? options(projects) : grouped(projects, ({ clientName }) => clientName)}
      </Pick>
      <Pick label="Task" every="Every task" value={view.task} onChange={(task) => narrow({ task })}>
        {view.project
          ? options(tasks)
          : grouped(tasks, ({ projectId }) => projects.find(({ id }) => id === projectId)?.name ?? "")}
      </Pick>
      <span className={styles.picker}>
        <button type="button" className={styles.pick} aria-haspopup="dialog" onClick={() => setChoosingDays(true)}>
          {daysName(view, today)}
        </button>
        <Chevron />
      </span>
      <Button look="main" className={styles.add} onClick={() => setEditing({ kind: "new", date: today })}>
        Add time
      </Button>
      <Dialog open={choosingDays} onClose={() => setChoosingDays(false)} title="Which days">
        <DaysForm
          view={view}
          onChoose={(days) => {
            setChoosingDays(false);
            narrow(days);
          }}
        />
      </Dialog>
      <EntryDialog editing={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function Words({ find, onFind }: { find: string; onFind: (find: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (input.current && document.activeElement !== input.current) input.current.value = find;
  }, [find]);
  const search = () => {
    const words = input.current?.value.trim() ?? "";
    if (words !== find) onFind(words);
  };
  return (
    <form
      className={styles.words}
      onSubmit={(event) => {
        event.preventDefault();
        search();
      }}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="7" cy="7" r="4.6" />
        <path d="m10.6 10.6 3.4 3.4" />
      </svg>
      <input
        ref={input}
        type="search"
        aria-label="Search notes, tasks, commits"
        placeholder="Search notes, tasks, commits"
        defaultValue={find}
        maxLength={80}
        enterKeyHint="search"
        onBlur={search}
      />
    </form>
  );
}

type PickProps = {
  label: string;
  /** What it says when nothing is picked. */
  every: string;
  value: string | null;
  onChange: (id: string | null) => void;
  children: ReactNode;
};

const Pick = ({ label, every, value, onChange, children }: PickProps) => (
  <span className={styles.picker}>
    <select
      className={styles.pick}
      aria-label={label}
      value={value ?? ""}
      onChange={(event) => onChange(event.target.value || null)}
    >
      <option value="">{every}</option>
      {children}
    </select>
    <Chevron />
  </span>
);

const Chevron = () => (
  <svg viewBox="0 0 12 12" aria-hidden="true">
    <path d="m2.5 4.5 3.5 3.5 3.5-3.5" />
  </svg>
);

type Choice = { id: string; name: string };

const options = (choices: Choice[]) =>
  choices.map(({ id, name }) => (
    <option key={id} value={id}>
      {name}
    </option>
  ));

const grouped = <T extends Choice>(choices: T[], groupOf: (choice: T) => string) =>
  [...new Set(choices.map(groupOf))].map((group) => (
    <optgroup key={group} label={group}>
      {options(choices.filter((choice) => groupOf(choice) === group))}
    </optgroup>
  ));

type Days = Pick<LogView, "span" | "from" | "to">;

/** Days by name, or one by one. The same choice as dragging across the picture. */
function DaysForm({ view, onChoose }: { view: LogView; onChoose: (days: Days) => void }) {
  const [from, setFrom] = useState(view.from ?? "");
  const [to, setTo] = useState(view.to ?? "");
  return (
    <div className={styles.which}>
      <ul>
        {(Object.keys(SPAN_NAMES) as Span[]).map((span) => (
          <li key={span}>
            <button
              type="button"
              aria-pressed={view.span === span}
              onClick={() => onChoose({ span, from: null, to: null })}
            >
              {SPAN_NAMES[span]}
            </button>
          </li>
        ))}
      </ul>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onChoose(from || to ? { span: null, from: from || null, to: to || null } : { span: "all", from, to: null });
        }}
      >
        <TextField label="First day" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <TextField label="Last day" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <Button look="main" type="submit">
          Show these days
        </Button>
      </form>
    </div>
  );
}
