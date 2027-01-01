import { useState } from "react";
import { formatMinutes } from "@/domain/time";
import { useLoad } from "@/ui/app";
import { Button } from "@/ui/button";
import { SelectField } from "@/ui/field";
import { Link } from "@/ui/link";
import { Problem } from "@/ui/notice";
import { PageTop } from "@/ui/page-top";
import { Unread } from "@/ui/unread";
import { ClientsCheck } from "./clients-check";
import { HoursCheck } from "./hours-check";
import { loadImports } from "./import-actions";
import s from "./import.module.css";
import { openFile, type Opened } from "./open-file";
import { PastImports } from "./past-imports";

type Kind = "hours" | "clients";

const NEEDS: Record<Kind, string> = {
  hours:
    "A CSV file from Toggl, Harvest, Clockify or a spreadsheet, with its headings in the first row. It needs a date, a client or a project, and how long it took or the start and end. Hours with a rate or an amount are priced by it.",
  clients:
    "A CSV file with its headings in the first row. It needs a name, and can have an email, an address and a rate.",
};

export function ImportScreen() {
  const { data, problem } = useLoad(loadImports);
  const [kind, setKind] = useState<Kind>("hours");
  const [file, setFile] = useState<Opened | null>(null);
  const [done, setDone] = useState<string | null>(null);
  if (!data) return <Unread here="/settings" problem={problem} />;
  const minutes = data.past.reduce((sum, one) => sum + one.minutes, 0);
  const Check = kind === "hours" ? HoursCheck : ClientsCheck;
  const choose = (opened: Opened | null) => {
    setDone(null);
    setFile(opened);
  };
  return (
    <main>
      <PageTop
        here="/settings"
        title={
          minutes
            ? `${formatMinutes(minutes)} of logged time came from files.`
            : "Bring in hours you logged somewhere else."
        }
      />
      <section className={s.step}>
        {file ? (
          <>
            <div className={s.head}>
              <h2 className={s.name}>{file.name}</h2>
              <Button look="text" className={s.tap} onClick={() => choose(null)}>
                Choose another file
              </Button>
            </div>
            <Check
              file={file}
              clients={data.clients}
              currency={data.currency}
              onDone={(said) => {
                choose(null);
                setDone(said);
              }}
            />
          </>
        ) : (
          <ChooseFile kind={kind} onKind={setKind} done={done} onFile={choose} />
        )}
      </section>
      {data.past.length ? <PastImports past={data.past} /> : null}
    </main>
  );
}

type ChooseProps = { kind: Kind; onKind: (kind: Kind) => void; done: string | null; onFile: (file: Opened) => void };

function ChooseFile({ kind, onKind, done, onFile }: ChooseProps) {
  const [wrong, setWrong] = useState<string | null>(null);
  const open = (file: File) => {
    setWrong(null);
    openFile(file).then(onFile, (error: unknown) => setWrong((error as Error).message));
  };
  return (
    <>
      <Link href="/settings" className={s.back}>
        Back to Settings
      </Link>
      {done ? (
        <p role="status" className={s.done}>
          {done}
        </p>
      ) : null}
      <Problem>{wrong}</Problem>
      <h2>Choose a file</h2>
      <SelectField
        label="What is in it"
        value={kind}
        onChange={(event) => onKind(event.target.value === "clients" ? "clients" : "hours")}
      >
        <option value="hours">Hours</option>
        <option value="clients">Clients</option>
      </SelectField>
      <p className={s.note}>{NEEDS[kind]} You see it all before anything is saved.</p>
      <label className={s.file}>
        <span>CSV file</span>
        <input
          type="file"
          accept=".csv,.tsv,.txt,text/csv"
          onChange={({ target }) => {
            const [file] = target.files ?? [];
            if (file) open(file);
            target.value = "";
          }}
        />
      </label>
    </>
  );
}
