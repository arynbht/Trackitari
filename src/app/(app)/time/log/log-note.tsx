"use client";

import { startTransition, useOptimistic, useRef, useState } from "react";
import type { Block } from "@/domain/day";
import { whyLocked } from "@/domain/locked";
import { reach, UNREACHED } from "../../_time/add-time";
import { saveNote } from "./actions";
import styles from "./log.module.css";

/** A note that is changed where it stands. Enter or leaving it saves, Escape puts it back. */
export function LogNote({ block, name }: { block: Block; name: string }) {
  const button = useRef<HTMLButtonElement>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, showSoon] = useOptimistic(block.note);
  const why = whyLocked(block);

  if (why) {
    return (
      <span className={styles.note} title={why}>
        {block.note}
      </span>
    );
  }

  const stop = (refocus: boolean) => {
    setTyped(null);
    setError(null);
    if (refocus) requestAnimationFrame(() => button.current?.focus());
  };
  const save = (refocus: boolean) => {
    const next = typed?.trim() ?? "";
    if (typed === null) return;
    stop(refocus);
    if (next === block.note) return;
    startTransition(async () => {
      showSoon(next);
      const answer = await reach(() => saveNote({ id: block.id, note: next }));
      if (answer.reached && answer.result.ok) return;
      setTyped(next);
      setError(answer.reached && !answer.result.ok ? answer.result.error : UNREACHED);
    });
  };

  return (
    <span className={styles.note}>
      {typed === null ? (
        <button
          ref={button}
          type="button"
          className={note ? undefined : styles.noNote}
          title={note}
          aria-label={note ? `Note, ${note}. Change it` : `Add a note to ${name}`}
          onClick={() => setTyped(block.note)}
        >
          {note || "Add a note"}
        </button>
      ) : (
        <input
          autoFocus={!error}
          aria-label={`Note for ${name}`}
          aria-invalid={error ? true : undefined}
          maxLength={2000}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") save(true);
            if (event.key === "Escape") stop(true);
          }}
          onBlur={() => save(false)}
        />
      )}
      {error ? (
        <small role="alert" className={styles.wrong}>
          {error}
        </small>
      ) : null}
    </span>
  );
}
