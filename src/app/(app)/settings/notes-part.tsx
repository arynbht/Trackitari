"use client";

import { useState } from "react";
import { Button } from "@/ui/button";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { saveNotes } from "./actions";
import styles from "./settings.module.css";

/** `ready` is whether the app has a key for Claude. The key is a secret, so it is never typed in here. */
export function NotesPart({ on, ready }: { on: boolean; ready: boolean }) {
  const [allowed, setAllowed] = useState(on);
  const { run, busy, error } = useAction();
  const change = () =>
    run(
      () => saveNotes(!allowed),
      () => setAllowed(!allowed),
    );
  return (
    <section className={styles.part}>
      <h2>Notes from commits</h2>
      <div className={styles.form}>
        <p>
          {allowed ? "On. " : "Off. "}
          Claude can turn the commits behind a suggestion into one sentence your client will understand. It writes only
          when someone presses “Write the note”, and is sent the titles of those commits and nothing else.
        </p>
        {ready ? null : (
          <p>
            To use it, add your Anthropic key where the app is hosted, as ANTHROPIC_API_KEY, and choose CLAUDE_MODEL.
          </p>
        )}
        <Problem>{error}</Problem>
        <div className={styles.save}>
          <Button disabled={busy || (!ready && !allowed)} onClick={change}>
            {allowed ? "Turn off" : "Turn on"}
          </Button>
        </div>
      </div>
    </section>
  );
}
