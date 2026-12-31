"use client";

import { useEffect, useState, useTransition } from "react";
import type { Block } from "@/domain/day";
import type { QuickAddProject } from "@/domain/quick-add";
import { formatMinutes } from "@/domain/time";
import type { Result } from "@/server/action";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { projectChoices, removeEntry, saveEntry, start as startTimer } from "./actions";
import styles from "./entry-dialog.module.css";
import { ProjectSelect } from "./project-select";

/** What the window is for: a new timer, new time on a day, or time that is already there. */
export type Editing = { kind: "timer" } | { kind: "new"; date: string } | { kind: "entry"; date: string; block: Block };

const TITLES = { timer: "Start a timer", new: "Add time", entry: "Change this time" };

const two = (n: number) => String(n).padStart(2, "0");
const toClock = (minutes: number | null) =>
  minutes === null ? "" : `${two(Math.floor(minutes / 60) % 24)}:${two(minutes % 60)}`;

/** "9:30" or "1:30" as minutes. NaN when it isn't one, which the server answers in words. */
const fromClock = (text: string) => {
  const match = /^(\d{1,2})(?::(\d{2}))?$/.exec(text.trim());
  return match ? Number(match[1]) * 60 + Number(match[2] ?? 0) : NaN;
};

export function EntryDialog({ editing, onClose }: { editing: Editing | null; onClose: () => void }) {
  const locked = editing?.kind === "entry" && editing.block.billed;
  return (
    <Dialog open={editing !== null} onClose={onClose} title={editing ? TITLES[editing.kind] : ""}>
      {locked ? (
        <p>This time is on an invoice, so it can&apos;t change. Take it off the draft, or void the invoice, first.</p>
      ) : editing ? (
        <EntryForm editing={editing} onDone={onClose} />
      ) : null}
    </Dialog>
  );
}

function EntryForm({ editing, onDone }: { editing: Editing; onDone: () => void }) {
  const block = editing.kind === "entry" ? editing.block : null;
  const [projects, setProjects] = useState<QuickAddProject[]>([]);
  const [projectId, setProjectId] = useState(block?.projectId ?? "");
  const [note, setNote] = useState(block?.note ?? "");
  const [date, setDate] = useState(editing.kind === "timer" ? "" : editing.date);
  const [from, setFrom] = useState(toClock(block?.start ?? null));
  const [length, setLength] = useState(block ? formatMinutes(block.minutes) : "");
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  useEffect(() => {
    let open = true;
    void projectChoices().then((found) => open && setProjects(found));
    return () => {
      open = false;
    };
  }, []);

  const run = (work: () => Promise<Result<unknown>>) =>
    startSaving(async () => {
      const result = await work();
      if (result.ok) onDone();
      else setError(result.error);
    });

  const save = () => {
    if (editing.kind === "timer") return startTimer({ projectId, note });
    const start = from ? fromClock(from) : null;
    return saveEntry({ id: block?.id ?? null, projectId, note, date, start, minutes: fromClock(length) });
  };

  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        run(save);
      }}
    >
      <ProjectSelect projects={projects} value={projectId} onChange={setProjectId} />
      <TextField
        label="What you did"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={2000}
        hint="Your client reads this on the invoice."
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
        <Button look="main" type="submit" disabled={saving}>
          {editing.kind === "timer" ? "Start" : "Save"}
        </Button>
        {block ? (
          <Button look="text" disabled={saving} onClick={() => run(() => removeEntry(block.id))}>
            Delete this time
          </Button>
        ) : null}
      </div>
    </form>
  );
}
