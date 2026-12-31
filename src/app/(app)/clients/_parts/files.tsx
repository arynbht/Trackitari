"use client";

import { useRef } from "react";
import { Button } from "@/ui/button";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { addFile, deleteFile } from "./actions";
import { DeleteButton } from "./delete-button";
import styles from "./parts.module.css";
import { Section } from "./section";

export type FileLine = { id: string; name: string; day: string; canDelete: boolean };

/** The server takes 4 MB with everything around the file, so the file itself has to be a little smaller. */
const MOST = 3_900_000;

type Props = { files: FileLine[]; owner: { clientId: string; projectId?: string } };

export function Files({ files, owner }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const { run, busy, error, setError } = useAction();
  const add = (file: File) => {
    if (file.size > MOST) setError(`${file.name} is over 3.9 MB. Make it smaller, or put a link to it in a note.`);
    else run(() => addFile({ ...owner, file }));
  };
  return (
    <Section
      title="Files"
      action={
        <Button look="text" aria-label="Add a file" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? "Adding" : "Add"}
        </Button>
      }
    >
      <input
        ref={input}
        type="file"
        hidden
        aria-label="File to add"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) add(file);
          event.target.value = "";
        }}
      />
      <Problem>{error}</Problem>
      {files.length ? (
        <ul>
          {files.map(({ id, name, day, canDelete }) => (
            <li key={id} className={styles.line}>
              <a href={`/files/${id}`} download>
                {name}
              </a>
              <span>{day}</span>
              {canDelete ? <DeleteButton what={name} work={() => deleteFile(id)} /> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.none}>No files yet.</p>
      )}
    </Section>
  );
}
