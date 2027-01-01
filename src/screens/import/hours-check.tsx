import { useMemo, useState } from "react";
import type { ClientNames } from "@/data/import-names";
import type { ImportRow, Preview } from "@/data/imports";
import {
  guessColumns,
  missingColumns,
  needsDayFirst,
  readRows,
  rowKeys,
  type Columns,
  type Field,
} from "@/domain/import-rows";
import { formatDate, formatMinutes } from "@/domain/time";
import { useLoad } from "@/ui/app";
import { Button } from "@/ui/button";
import { SelectField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { ColumnsForm } from "./columns-form";
import { bringInHours, previewOf } from "./import-actions";
import s from "./import.module.css";
import { BadRows, counted, Lines, problemLines, type Line } from "./lines";
import type { Opened } from "./open-file";
import { useNames, type Choice } from "./use-names";

const FIELDS: Record<Field, string> = {
  date: "Date",
  client: "Client",
  project: "Project",
  note: "What was done",
  length: "How long it took",
  start: "Start",
  end: "End",
  billable: "Billable, yes or no",
  billed: "Invoiced, yes or no",
};

type Props = { file: Opened; clients: ClientNames[]; onDone: (said: string) => void };

/** A file of hours: which column is what, which way round its dates are, then what would come in. */
export function HoursCheck({ file, clients, onDone }: Props) {
  const { cells } = file;
  const header = cells[0] ?? [];
  const [columns, setColumns] = useState<Columns>(() => guessColumns(header));
  const [picked, setPicked] = useState<boolean | null>(null);
  const missing = missingColumns(columns);
  const order = useMemo(() => needsDayFirst(cells, columns), [cells, columns]);
  const dayFirst = order === "ask" ? picked : order === "yes";
  return (
    <>
      <ColumnsForm fields={FIELDS} header={header} columns={columns} onChange={setColumns} missing={missing} />
      {missing ? null : dayFirst === null ? (
        <>
          <p className={s.note}>The dates can be read two ways. In this file, what is 01/02/2026?</p>
          <div className={s.choices}>
            <Button onClick={() => setPicked(true)}>1 February</Button>
            <Button onClick={() => setPicked(false)}>2 January</Button>
          </div>
        </>
      ) : (
        <Review file={file} columns={columns} dayFirst={dayFirst} clients={clients} onDone={onDone} />
      )}
    </>
  );
}

const totalOf = (rows: ImportRow[]) => rows.reduce((sum, row) => sum + row.minutes, 0);

/** The rows that can come in, known by the file's own words, and what is wrong with the others. */
function sortRows(cells: string[][], columns: Columns, dayFirst: boolean) {
  const read = readRows(cells, columns, { dayFirst });
  const good = read.flatMap((row) => ("problems" in row ? [] : [row]));
  const keys = rowKeys(good);
  return { ready: good.map((row, i) => ({ ...row, key: keys[i]! })), problems: problemLines(read) };
}

const inWords = ({ line, date, client, project, note, minutes }: ImportRow): Line => ({
  line,
  text: [formatDate(date, "full"), client, project, formatMinutes(minutes), note].filter(Boolean).join(", "),
});

function Review({ file, columns, dayFirst, clients, onDone }: Props & { columns: Columns; dayFirst: boolean }) {
  const { ready, problems } = useMemo(() => sortRows(file.cells, columns, dayFirst), [file.cells, columns, dayFirst]);
  const { rows, choices } = useNames(ready, clients);
  const { data, problem } = useLoad(useMemo(() => previewOf(rows), [rows]));
  const preview = data?.rows === rows ? data.preview : null;
  return (
    <>
      <BadRows lines={problems} />
      <Names choices={choices} />
      <Problem>{problem}</Problem>
      {rows.length ? null : <p className={s.note}>No row in this file can be brought in.</p>}
      {preview ? <Ready rows={rows} preview={preview} fileName={file.name} onDone={onDone} /> : null}
    </>
  );
}

type ReadyProps = { rows: ImportRow[]; preview: Preview; fileName: string; onDone: (said: string) => void };

function Ready({ rows, preview, fileName, onDone }: ReadyProps) {
  const [allBilled, setAllBilled] = useState(false);
  const { run, busy, error } = useAction();
  const there = new Set(preview.alreadyThere);
  const fresh = rows.filter((row) => !there.has(row.line));
  const repeats = rows.filter((row) => there.has(row.line));
  const what = `${counted(fresh.length, "row")}, ${formatMinutes(totalOf(fresh))}`;
  const save = () =>
    run(
      () => bringInHours({ fileName, rows, allBilled }),
      () => onDone(`Brought in ${what} from ${fileName}.`),
    );
  return (
    <>
      {fresh.length ? (
        <>
          <h3>What comes in</h3>
          <Lines lines={fresh.map(inWords)} label="Rows that come in" />
        </>
      ) : null}
      <Additions preview={preview} />
      {repeats.length ? (
        <>
          <p className={s.note}>
            {repeats.length === 1 ? "1 row is" : `${counted(repeats.length, "row")} are`} here already and will be left
            out.
          </p>
          <Lines lines={repeats.map(inWords)} label="Rows that are here already" />
        </>
      ) : null}
      {fresh.length ? <Billed fresh={fresh} checked={allBilled} onChange={setAllBilled} disabled={busy} /> : null}
      <Problem>{error}</Problem>
      <Button look="main" className={s.go} disabled={busy || !fresh.length} onClick={save}>
        {fresh.length ? `Bring in ${what}` : "Nothing new to bring in"}
      </Button>
    </>
  );
}

type BilledProps = { fresh: ImportRow[]; checked: boolean; onChange: (checked: boolean) => void; disabled: boolean };

function Billed({ fresh, checked, onChange, disabled }: BilledProps) {
  const told = fresh.filter((row) => row.billed).length;
  return (
    <>
      <label className={s.again}>
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
        />
        I have billed all of these already
      </label>
      <p className={s.note}>
        {checked
          ? "They are never offered for an invoice, and can’t be changed here."
          : "They count as not billed yet, at the rates your clients have here. Rates in the file aren’t read."}
        {!checked && told ? ` The file says ${counted(told, "row")} went on an invoice, so those count as billed.` : ""}
      </p>
    </>
  );
}

function Names({ choices }: { choices: Choice[] }) {
  if (!choices.length) return null;
  return (
    <>
      <h3>Names you don’t have yet</h3>
      <div className={s.names}>
        {choices.map((choice) => (
          <SelectField
            key={choice.id}
            label={choice.label}
            value={choice.value}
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

function Additions({ preview: { newClients, newProjects } }: { preview: Preview }) {
  const projects = newProjects.map(({ client, project }) => `${project} for ${client}`);
  return (
    <>
      {newClients.length ? (
        <p className={s.note}>
          Adds the {newClients.length === 1 ? "client" : "clients"} {newClients.join(", ")}.
        </p>
      ) : null}
      {projects.length ? (
        <p className={s.note}>
          Adds the {projects.length === 1 ? "project" : "projects"} {projects.join(", ")}.
        </p>
      ) : null}
    </>
  );
}
