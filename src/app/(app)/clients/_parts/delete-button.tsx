"use client";

import { useState } from "react";
import type { Result } from "@/server/action";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import styles from "./parts.module.css";

type Props = {
  /** What goes, such as "Office hours.xlsx" or "this note". */
  what: string;
  /** What happens to anything that hangs on it. */
  warning?: string;
  work: () => Promise<Result<unknown>>;
  onDone?: () => void;
};

/** Asks once more before something is gone for good. */
export function DeleteButton({ what, warning, work, onDone }: Props) {
  const [asking, setAsking] = useState(false);
  const { run, busy, error } = useAction();
  return (
    <>
      <Button look="text" aria-label={`Delete ${what}`} onClick={() => setAsking(true)}>
        Delete
      </Button>
      <Dialog open={asking} onClose={() => setAsking(false)} title={`Delete ${what}?`}>
        <div className={styles.form}>
          <p>{warning ?? "It can't be brought back."}</p>
          <Problem>{error}</Problem>
          <div className={styles.ends}>
            <Button
              look="main"
              disabled={busy}
              onClick={() =>
                run(work, () => {
                  setAsking(false);
                  onDone?.();
                })
              }
            >
              Delete for good
            </Button>
            <Button onClick={() => setAsking(false)}>Keep</Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
