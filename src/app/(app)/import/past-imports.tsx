"use client";

import { useState } from "react";
import { formatMinutes } from "@/domain/time";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Problem } from "@/ui/notice";
import { undo } from "./actions";
import { counted } from "./check-step";
import styles from "./import.module.css";

export type PastRow = {
  id: string;
  fileName: string;
  rowCount: number;
  minutes: number;
  /** The day it was brought in, ready to read. */
  on: string;
  undone: boolean;
};

export function PastImports({ past }: { past: PastRow[] }) {
  const [asked, setAsked] = useState<PastRow | null>(null);
  const [removing, setRemoving] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  function ask(file: PastRow | null) {
    setAsked(file);
    setRefusal(null);
  }

  async function remove(id: string) {
    setRemoving(true);
    setRefusal(null);
    try {
      const result = await undo(id);
      if (result.ok) setAsked(null);
      else setRefusal(result.error);
    } catch {
      setRefusal("That didn't reach us. Reload the page to see whether it was undone.");
    }
    setRemoving(false);
  }

  return (
    <section className={styles.past}>
      <h2>Files brought in</h2>
      <ul>
        {past.map((file) => (
          <li key={file.id} className={styles.row}>
            <div className={styles.who}>
              <b>{file.fileName}</b>
              <small>
                {counted(file.rowCount, "row")}, brought in {file.on}
              </small>
            </div>
            <span className={styles.time}>{file.undone ? "Undone" : formatMinutes(file.minutes)}</span>
            {file.undone ? null : (
              <Button
                look="text"
                className={styles.undo}
                aria-label={`Undo ${file.fileName}`}
                onClick={() => ask(file)}
              >
                Undo
              </Button>
            )}
          </li>
        ))}
      </ul>
      <Dialog open={asked !== null} onClose={() => ask(null)} title="Undo this file?">
        {asked ? (
          <div className={styles.confirm}>
            <p>
              This removes the {formatMinutes(asked.minutes)} still logged from {asked.fileName}, with any changes made
              to it since. Clients and projects it added stay.
            </p>
            <Problem>{refusal}</Problem>
            <Button look="main" disabled={removing} onClick={() => remove(asked.id)}>
              {removing ? "Removing" : `Remove ${formatMinutes(asked.minutes)}`}
            </Button>
          </div>
        ) : null}
      </Dialog>
    </section>
  );
}
