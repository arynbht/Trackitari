"use client";

import { useId, useState } from "react";
import { formatDate } from "@/domain/time";
import type { NoteRow } from "@/server/notes";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { deleteNote, writeNote } from "./actions";
import { DeleteButton } from "./delete-button";
import styles from "./parts.module.css";
import { Section } from "./section";

type Props = { notes: NoteRow[]; owner: { clientId: string; projectId?: string } };

export function Notes({ notes, owner }: Props) {
  const [writing, setWriting] = useState(false);
  return (
    <Section
      title="Notes"
      action={
        <Button look="text" onClick={() => setWriting(true)}>
          Write one
        </Button>
      }
    >
      {notes.length ? (
        <ul>
          {notes.map((note) => (
            <li key={note.id} className={styles.note}>
              <p>{note.body}</p>
              <footer>
                <span>
                  {note.by}, {formatDate(note.day)}
                </span>
                {note.canDelete ? <DeleteButton what="this note" work={() => deleteNote(note.id)} /> : null}
              </footer>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.none}>Nothing written down yet.</p>
      )}
      <Dialog open={writing} onClose={() => setWriting(false)} title="Write a note">
        <NoteForm owner={owner} onDone={() => setWriting(false)} />
      </Dialog>
    </Section>
  );
}

function NoteForm({ owner, onDone }: Pick<Props, "owner"> & { onDone: () => void }) {
  const [body, setBody] = useState("");
  const { run, busy, error } = useAction();
  const id = useId();
  return (
    <form
      className={styles.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        run(() => writeNote({ ...owner, body }), onDone);
      }}
    >
      <div className={styles.long}>
        <label htmlFor={id}>Note</label>
        <textarea id={id} rows={5} maxLength={4000} value={body} onChange={(event) => setBody(event.target.value)} />
      </div>
      <p className={styles.aside}>
        {owner.projectId ? "Everyone on your team can read it." : "Owners and managers can read it."} Your client
        can&apos;t.
      </p>
      <Problem>{error}</Problem>
      <div>
        <Button look="main" type="submit" disabled={busy}>
          Save note
        </Button>
      </div>
    </form>
  );
}
