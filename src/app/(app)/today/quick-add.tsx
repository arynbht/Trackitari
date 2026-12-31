"use client";

import { useState, useTransition } from "react";
import { quickAdd } from "../_time/actions";
import styles from "./quick-add.module.css";

/** Add time in one line of plain words. Only on a phone, at the bottom, where the thumb is: Ctrl K does it elsewhere. */
export function QuickAdd({ date, example }: { date: string; example: string }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  return (
    <form
      className={styles.add}
      onSubmit={(event) => {
        event.preventDefault();
        startSaving(async () => {
          const result = await quickAdd({ text, date });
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
