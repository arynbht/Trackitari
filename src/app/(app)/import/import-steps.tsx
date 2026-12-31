"use client";

import { useEffect, useMemo, useState } from "react";
import { parseCsv } from "@/domain/csv";
import { guessColumns, needsDayFirst, readRows, type Columns, type ReadRow } from "@/domain/import-rows";
import { formatDate, formatMinutes } from "@/domain/time";
import type { ClientNames, ImportRow, Preview } from "@/server/imports";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { SelectField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { bringIn, previewRows, undo } from "./actions";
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

type Chosen = { name: string; cells: string[][]; columns: Columns };

const MOST_ROWS = 5000;
/** A server action takes 1 MB, so this leaves room for what goes with the rows. */
const MOST_BYTES_SENT = 900_000;
const MOST_FILE_BYTES = 2_000_000;
const LONGEST_NAME = 160;
const TOO_BIG = "This file is too big to bring in at once. Split it into smaller files and bring in each one.";

const counted = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
const totalOf = (rows: ImportRow[]) => rows.reduce((sum, row) => sum + row.minutes, 0);
const same = (text: string) => text.toLowerCase();

/** The file's cells and columns. Throws with what is wrong with it, in words for the person. */
async function openFile(file: File): Promise<Chosen> {
  if (file.size > MOST_FILE_BYTES) throw new Error(TOO_BIG);
  const cells = parseCsv(await file.text());
  const columns = guessColumns(cells[0] ?? []);
  const timed = columns.length !== undefined || (columns.start !== undefined && columns.end !== undefined);
  if (columns.date === undefined || columns.client === undefined || !timed) {
    throw new Error("The file needs a heading row with Date, Client, and either Hours or Start and End.");
  }
  const rows = readRows(cells, columns, { dayFirst: false });
  if (!rows.length) throw new Error("The file has no rows under its headings.");
  if (rows.length > MOST_ROWS) {
    throw new Error(`A file can bring in at most 5,000 rows, and this one has ${rows.length.toLocaleString("en-US")}.`);
  }
  if (new Blob([JSON.stringify(rows)]).size > MOST_BYTES_SENT) throw new Error(TOO_BIG);
  return { name: file.name, cells, columns };
}

type Line = { line: number; text: string };

/** Rows that can be brought in, and what is wrong with the others. */
function sortRows(read: ReadRow[]) {
  const ready: ImportRow[] = [];
  const problems: Line[] = [];
  for (const row of read) {
    if ("problems" in row) {
      problems.push({ line: row.line, text: row.problems.join(". ") });
    } else if (!row.client) {
      problems.push({ line: row.line, text: "There's no client" });
    } else if (row.client.length > LONGEST_NAME || row.project.length > LONGEST_NAME) {
      problems.push({ line: row.line, text: "A client or project name is longer than 160 characters" });
    } else {
      ready.push({ ...row, project: row.project || "General" });
    }
  }
  return { ready, problems };
}

export function ImportSteps({ clients, past }: { clients: ClientNames[]; past: PastRow[] }) {
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function choose(file: File) {
    setWrong(null);
    setDone(null);
    try {
      setChosen(await openFile(file));
    } catch (error) {
      setWrong((error as Error).message);
    }
  }

  return (
    <>
      <section className={styles.step}>
        {chosen ? (
          <CheckStep
            chosen={chosen}
            clients={clients}
            onBack={() => setChosen(null)}
            onDone={(message) => {
              setChosen(null);
              setDone(message);
            }}
          />
        ) : (
          <>
            {done ? (
              <p role="status" className={styles.done}>
                {done}
              </p>
            ) : null}
            <Problem>{wrong}</Problem>
            <h2>Choose a file</h2>
            <p className={styles.note}>
              A CSV file from a spreadsheet or another time tracker, with a heading row: Date, Client, and either Hours
              or Start and End. Project and Description are read too. The hours are logged as yours, and you can check
              them before anything is saved.
            </p>
            <label className={styles.file}>
              <span>CSV file</span>
              <input
                type="file"
                accept=".csv,.tsv,.txt,text/csv"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void choose(file);
                }}
              />
            </label>
          </>
        )}
      </section>
      {past.length ? <PastImports past={past} /> : null}
    </>
  );
}

type CheckProps = {
  chosen: Chosen;
  clients: ClientNames[];
  onBack: () => void;
  onDone: (message: string) => void;
};

function CheckStep({ chosen, clients, onBack, onDone }: CheckProps) {
  const { name, cells, columns } = chosen;
  const order = useMemo(() => needsDayFirst(cells, columns), [cells, columns]);
  const [dayFirst, setDayFirst] = useState(order === "ask" ? null : order === "yes");
  const heading = (
    <div className={styles.head}>
      <h2 className={styles.name}>{name}</h2>
      <Button look="text" className={styles.tap} onClick={onBack}>
        Choose another file
      </Button>
    </div>
  );

  if (dayFirst === null) {
    return (
      <>
        {heading}
        <p className={styles.note}>The dates can be read two ways. In this file, what is 01/02/2026?</p>
        <div className={styles.choices}>
          <Button onClick={() => setDayFirst(true)}>1 February</Button>
          <Button onClick={() => setDayFirst(false)}>2 January</Button>
        </div>
      </>
    );
  }
  return (
    <>
      {heading}
      <Review chosen={chosen} dayFirst={dayFirst} clients={clients} onDone={onDone} />
    </>
  );
}

/** What the person picked for names the workspace doesn't have. No entry means add it as new. */
type Renames = Record<string, string>;

const projectKey = (row: ImportRow) => JSON.stringify([same(row.client), same(row.project)]);

const uniqueBy = (rows: ImportRow[], key: (row: ImportRow) => string) => [
  ...new Map(rows.map((row) => [key(row), row])).values(),
];

function useNames(ready: ImportRow[], clients: ClientNames[]) {
  const [clientPicks, setClientPicks] = useState<Renames>({});
  const [projectPicks, setProjectPicks] = useState<Renames>({});
  const clientOf = (name: string) => clients.find((client) => same(client.name) === same(name));

  const withClients = useMemo(
    () => ready.map((row) => ({ ...row, client: clientPicks[same(row.client)] || row.client })),
    [ready, clientPicks],
  );
  const rows = useMemo(
    () => withClients.map((row) => ({ ...row, project: projectPicks[projectKey(row)] || row.project })),
    [withClients, projectPicks],
  );

  const choices = [
    ...uniqueBy(ready, (row) => same(row.client))
      .filter((row) => clients.length && !clientOf(row.client))
      .map((row) => ({
        id: `client ${same(row.client)}`,
        label: `Client “${row.client}” in your file`,
        fresh: "Add as a new client",
        options: clients.map((client) => client.name),
        value: clientPicks[same(row.client)] ?? "",
        pick: (value: string) => setClientPicks({ ...clientPicks, [same(row.client)]: value }),
      })),
    ...uniqueBy(withClients, projectKey).flatMap((row) => {
      const client = clientOf(row.client);
      if (!client?.projects.length || client.projects.some((project) => same(project) === same(row.project))) return [];
      return {
        id: `project ${projectKey(row)}`,
        label: `Project “${row.project}” for ${client.name}`,
        fresh: "Add as a new project",
        options: client.projects,
        value: projectPicks[projectKey(row)] ?? "",
        pick: (value: string) => setProjectPicks({ ...projectPicks, [projectKey(row)]: value }),
      };
    }),
  ];

  return { rows, choices };
}

type Checked = { rows: ImportRow[]; preview?: Preview; error?: string };

/** The server's answer about these rows, or null while it is on its way. */
function usePreview(rows: ImportRow[]) {
  const [checked, setChecked] = useState<Checked | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!rows.length) return;
    let wanted = true;
    previewRows(rows).then(
      (result) => {
        if (wanted) setChecked(result.ok ? { rows, preview: result.data } : { rows, error: result.error });
      },
      () => {
        if (wanted) setChecked({ rows, error: "The check didn't reach us. Nothing was brought in." });
      },
    );
    return () => {
      wanted = false;
    };
  }, [rows, attempt]);

  const retry = () => {
    setChecked(null);
    setAttempt(attempt + 1);
  };
  return { checked: checked?.rows === rows ? checked : null, retry };
}

type ReviewProps = {
  chosen: Chosen;
  dayFirst: boolean;
  clients: ClientNames[];
  onDone: (message: string) => void;
};

function Review({ chosen: { name, cells, columns }, dayFirst, clients, onDone }: ReviewProps) {
  const { ready, problems } = useMemo(
    () => sortRows(readRows(cells, columns, { dayFirst })),
    [cells, columns, dayFirst],
  );
  const { rows, choices } = useNames(ready, clients);
  const { checked, retry } = usePreview(rows);
  const [again, setAgain] = useState(false);
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  const preview = checked?.preview;
  const there = new Set(preview?.alreadyThere);
  const sent = again ? rows : rows.filter((row) => !there.has(row.line));
  const what = `${counted(sent.length, "row")}, ${formatMinutes(totalOf(sent))}`;

  async function send() {
    setSending(true);
    setRefusal(null);
    try {
      const result = await bringIn({ fileName: name, rows: sent });
      if (result.ok) return onDone(`Brought in ${what} from ${name}.`);
      setRefusal(result.error);
    } catch {
      setRefusal("That didn't reach us. Look for this file in the list below before you try again.");
    }
    setSending(false);
  }

  return (
    <>
      {problems.length ? <Problems lines={problems} /> : null}
      {choices.length ? <Names choices={choices} disabled={sending} /> : null}

      <CheckState count={rows.length} checked={checked} onRetry={retry} />

      {preview ? (
        <>
          <Additions preview={preview} />
          {there.size ? (
            <Repeats
              rows={rows.filter((row) => there.has(row.line))}
              again={again}
              onAgain={setAgain}
              disabled={sending}
            />
          ) : null}
          <Problem>{refusal}</Problem>
          <Button look="main" className={styles.go} disabled={sending || !sent.length} onClick={send}>
            {sending ? "Bringing in" : sent.length ? `Bring in ${what}` : "Nothing new to bring in"}
          </Button>
        </>
      ) : null}
    </>
  );
}

/** What to show instead of the answer: nothing to check, still checking, or a check that failed. */
function CheckState({ count, checked, onRetry }: { count: number; checked: Checked | null; onRetry: () => void }) {
  if (!count) return <p className={styles.note}>No row in this file can be brought in.</p>;
  if (!checked) {
    return (
      <p className={styles.note} aria-live="polite">
        Checking {counted(count, "row")}…
      </p>
    );
  }
  if (!checked.error) return null;
  return (
    <>
      <Problem>{checked.error}</Problem>
      <Button onClick={onRetry}>Try again</Button>
    </>
  );
}

function Problems({ lines }: { lines: Line[] }) {
  const one = lines.length === 1;
  return (
    <>
      <p className={styles.wrong}>
        {one ? "1 row has a problem" : `${counted(lines.length, "row")} have problems`} and will be left out. To bring{" "}
        {one ? "it" : "them"} in, fix the file and choose it again.
      </p>
      <Lines lines={lines} />
    </>
  );
}

function Names({ choices, disabled }: { choices: ReturnType<typeof useNames>["choices"]; disabled: boolean }) {
  return (
    <>
      <h3>Names you don’t have yet</h3>
      <div className={styles.names}>
        {choices.map((choice) => (
          <SelectField
            key={choice.id}
            label={choice.label}
            value={choice.value}
            disabled={disabled}
            onChange={(event) => choice.pick(event.target.value)}
          >
            <option value="">{choice.fresh}</option>
            {choice.options.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </SelectField>
        ))}
      </div>
    </>
  );
}

type RepeatsProps = { rows: ImportRow[]; again: boolean; onAgain: (again: boolean) => void; disabled: boolean };

/** The rows already logged, and the choice to add them a second time. */
function Repeats({ rows, again, onAgain, disabled }: RepeatsProps) {
  return (
    <>
      <p className={styles.note}>
        {rows.length === 1 ? "1 row is" : `${counted(rows.length, "row")} are`} already logged, with the same day,
        project, time and description.
      </p>
      <Lines
        lines={rows.map((row) => ({
          line: row.line,
          text: `${formatDate(row.date)}, ${row.client}, ${row.project}, ${formatMinutes(row.minutes)}`,
        }))}
      />
      <label className={styles.again}>
        <input type="checkbox" checked={again} disabled={disabled} onChange={(e) => onAgain(e.target.checked)} />
        Bring these in a second time
      </label>
    </>
  );
}

function Additions({ preview: { newClients, newProjects } }: { preview: Preview }) {
  const projects = newProjects.map(({ client, project }) => `${project} for ${client}`);
  return (
    <>
      {newClients.length ? (
        <p className={styles.note}>
          Adds the {newClients.length === 1 ? "client" : "clients"} {newClients.join(", ")}.
        </p>
      ) : null}
      {projects.length ? (
        <p className={styles.note}>
          Adds the {projects.length === 1 ? "project" : "projects"} {projects.join(", ")}.
        </p>
      ) : null}
    </>
  );
}

const SHOWN_AT_FIRST = 50;

function Lines({ lines }: { lines: Line[] }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className={styles.lines}>
        {(all ? lines : lines.slice(0, SHOWN_AT_FIRST)).map(({ line, text }) => (
          <li key={line}>
            <b>Line {line}</b>
            <span>{text}</span>
          </li>
        ))}
      </ul>
      {!all && lines.length > SHOWN_AT_FIRST ? (
        <Button look="text" className={styles.tap} onClick={() => setAll(true)}>
          Show all {counted(lines.length, "line")}
        </Button>
      ) : null}
    </>
  );
}

function PastImports({ past }: { past: PastRow[] }) {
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
