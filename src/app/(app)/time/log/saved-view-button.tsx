"use client";

import { useState } from "react";
import type { SavedView } from "@/server/saved-views";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { deleteView, saveView } from "./actions";
import styles from "./log.module.css";

/** Keeps what the log shows under a name, or lets go of the saved view that is open. */
export function SavedViewButton({ query, open }: { query: string; open: SavedView | undefined }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const { run, busy, error, setError } = useAction();
  if (open) {
    return (
      <>
        <Button look="text" disabled={busy} onClick={() => run(() => deleteView(open.id))}>
          Delete this view
        </Button>
        <Problem>{error}</Problem>
      </>
    );
  }
  const begin = () => {
    setName("");
    setError(null);
    setNaming(true);
  };
  return (
    <>
      <Button look="text" onClick={begin}>
        Save this view
      </Button>
      <Dialog open={naming} onClose={() => setNaming(false)} title="Save this view">
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            run(
              () => saveView({ name, query }),
              () => setNaming(false),
            );
          }}
        >
          <TextField
            label="Name"
            required
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
            hint="Only you see it. Days with a name, such as last month, move on with the calendar."
          />
          <Problem>{error}</Problem>
          <div>
            <Button look="main" type="submit" disabled={busy}>
              Save view
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
