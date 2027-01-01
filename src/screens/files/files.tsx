import { useRef } from "react";
import type { FileRow } from "@/data/files";
import { formatDate } from "@/domain/time";
import { Button } from "@/ui/button";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { DeleteButton } from "../clients/delete-button";
import parts from "../clients/parts.module.css";
import { Section } from "../clients/section";
import { addFile, removeFile, type FileOwner } from "./file-actions";
import styles from "./files.module.css";
import { OpenFile } from "./open-file";

/** The files kept about a client, or about one project. */
export function Files({ files, owner }: { files: FileRow[]; owner: FileOwner }) {
  const input = useRef<HTMLInputElement>(null);
  const { run, busy, error } = useAction();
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
          if (file) run(() => addFile(owner, file));
          // So the same file can be chosen again after it was refused.
          event.target.value = "";
        }}
      />
      <Problem>{error}</Problem>
      {files.length ? (
        <ul>
          {files.map(({ id, name, day }) => (
            <li key={id} className={parts.line}>
              <div>
                <OpenFile id={id} name={name} />
              </div>
              <span>{formatDate(day)}</span>
              <DeleteButton what={name} work={() => removeFile(id)} />
            </li>
          ))}
        </ul>
      ) : (
        <p className={parts.none}>No files yet.</p>
      )}
      <p className={styles.about}>Up to 10 MB each. They are kept with your data, so your copies have them too.</p>
    </Section>
  );
}
