import { useState } from "react";
import { formatMinutes } from "@/domain/time";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Problem } from "@/ui/notice";
import { PartActs } from "@/ui/part";
import { useAction } from "@/ui/use-action";
import { undoFile, type PastFile } from "./import-actions";
import s from "./import.module.css";
import { counted } from "./lines";

export function PastImports({ past }: { past: PastFile[] }) {
  const [asked, setAsked] = useState<PastFile | null>(null);
  const { run, busy, error, setError } = useAction();
  const ask = (file: PastFile | null) => {
    setError(null);
    setAsked(file);
  };
  return (
    <section className={s.past}>
      <h2>Files brought in</h2>
      <ul>
        {past.map((file) => (
          <li key={file.id} className={s.row}>
            <div className={s.who}>
              <b>{file.fileName}</b>
              <small>
                {counted(file.rowCount, file.kind === "hours" ? "row" : "client")}, brought in {file.on}
              </small>
            </div>
            <span className={s.time}>{amountOf(file)}</span>
            {file.undone ? null : (
              <Button look="text" className={s.undo} aria-label={`Undo ${file.fileName}`} onClick={() => ask(file)}>
                Undo
              </Button>
            )}
          </li>
        ))}
      </ul>
      <Dialog open={asked !== null} onClose={() => ask(null)} title="Undo this file?">
        {asked ? (
          <>
            <p>{whatGoes(asked)}</p>
            <Problem>{error}</Problem>
            <PartActs>
              <Button
                look="main"
                disabled={busy}
                onClick={() =>
                  run(
                    () => undoFile(asked.id),
                    () => ask(null),
                  )
                }
              >
                Take it out
              </Button>
              <Button onClick={() => ask(null)}>Keep it</Button>
            </PartActs>
          </>
        ) : null}
      </Dialog>
    </section>
  );
}

function amountOf({ undone, kind, minutes }: PastFile): string {
  if (undone) return "Undone";
  return kind === "hours" ? formatMinutes(minutes) : "";
}

const whatGoes = ({ kind, minutes, fileName }: PastFile) =>
  kind === "hours"
    ? `This removes the ${formatMinutes(minutes)} still logged from ${fileName}, with any changes made to it since. Clients and projects it added go too, unless you have used them.`
    : `This removes the clients ${fileName} added, unless you have used them since.`;
