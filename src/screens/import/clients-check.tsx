import { useMemo, useState } from "react";
import type { ClientNames } from "@/data/import-names";
import {
  guessClientColumns,
  readClients,
  type ClientColumns,
  type ClientField,
  type GoodClient,
} from "@/domain/import-clients";
import { typedAmount } from "@/screens/clients/project-dialog";
import { Button } from "@/ui/button";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { ColumnsForm } from "./columns-form";
import { bringInClients } from "./import-actions";
import s from "./import.module.css";
import { BadRows, counted, Lines, problemLines } from "./lines";
import type { Opened } from "./open-file";

const FIELDS: Record<ClientField, string> = {
  name: "Client",
  email: "Email",
  address: "Address",
  rate: "Hourly rate",
};

const inWords = ({ line, name, email, address, rateCents }: GoodClient) => ({
  line,
  text: [name, email, address.replace(/\s*\n\s*/g, ", "), rateCents === null ? "" : `${typedAmount(rateCents)} an hour`]
    .filter(Boolean)
    .join(", "),
});

type Props = { file: Opened; clients: ClientNames[]; onDone: (said: string) => void };

/** A file of clients. The ones the person has already are left as they are. */
export function ClientsCheck({ file, clients, onDone }: Props) {
  const header = file.cells[0] ?? [];
  const [columns, setColumns] = useState<ClientColumns>(() => guessClientColumns(header));
  const { run, busy, error } = useAction();
  const missing = columns.name === undefined ? "Choose which column has the client’s name." : null;
  const read = useMemo(() => readClients(file.cells, columns), [file.cells, columns]);
  const have = new Set(clients.map((client) => client.name.toLowerCase()));
  const good = read.flatMap((row) => ("problems" in row ? [] : [row]));
  const fresh = good.filter((row) => !have.has(row.name.toLowerCase()));
  const there = good.length - fresh.length;
  const what = counted(fresh.length, "client");
  const save = () =>
    run(
      () => bringInClients({ fileName: file.name, rows: fresh }),
      () => onDone(`Added ${what} from ${file.name}.`),
    );
  return (
    <>
      <ColumnsForm fields={FIELDS} header={header} columns={columns} onChange={setColumns} missing={missing} />
      {missing ? null : (
        <>
          <BadRows lines={problemLines(read)} />
          {fresh.length ? (
            <>
              <h3>Who comes in</h3>
              <Lines lines={fresh.map(inWords)} label="Clients that come in" />
            </>
          ) : null}
          {there ? (
            <p className={s.note}>
              You have {counted(there, "client")} from this file already. Nothing about {there === 1 ? "it" : "them"}{" "}
              changes.
            </p>
          ) : null}
          <Problem>{error}</Problem>
          <Button look="main" className={s.go} disabled={busy || !fresh.length} onClick={save}>
            {fresh.length ? `Add ${what}` : "Nobody new to add"}
          </Button>
        </>
      )}
    </>
  );
}
