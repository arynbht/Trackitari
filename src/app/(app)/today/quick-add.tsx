"use client";

import { useState, useTransition } from "react";
import { parseQuickAdd } from "@/domain/quick-add";
import { quickAdd } from "../_time/actions";
import { reach, UNREACHED, useAddTime } from "../_time/add-time";
import styles from "./quick-add.module.css";

/** Add time in one line of plain words. Only on a phone, at the bottom, where the thumb is: Ctrl K does it elsewhere. */
export function QuickAdd({ date, example }: { date: string; example: string }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const { projects, addTime } = useAddTime();

  /** Read here, so it works with no connection. The server may know of a client this page doesn't. */
  const add = async () => {
    const read = parseQuickAdd(text, projects);
    if (read.ok) {
      const { projectId, minutes, start, note } = read;
      const clientName = projects.find(({ id }) => id === projectId)?.clientName ?? "";
      const entry = { projectId, minutes, start, note, date, taskId: null };
      return addTime({ id: crypto.randomUUID(), clientName, entry });
    }
    const answer = await reach(() => quickAdd({ text, date }));
    return answer.reached ? answer.result : { ok: false as const, error: navigator.onLine ? UNREACHED : read.error };
  };

  return (
    <form
      className={styles.add}
      onSubmit={(event) => {
        event.preventDefault();
        startSaving(async () => {
          const result = await add();
          setError(result.ok ? null : result.error);
          if (result.ok) setText("");
        });
      }}
    >
      <input
        aria-label="Add time in your own words"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "quick-add-error" : undefined}
        placeholder={example}
        value={text}
        maxLength={300}
        required
        onChange={(event) => {
          setText(event.target.value);
          setError(null);
        }}
      />
      <button type="submit" disabled={saving}>
        Add
      </button>
      {error ? (
        <p id="quick-add-error" role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
    </form>
  );
}
