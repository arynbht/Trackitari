"use client";

import { useState } from "react";
import { parseCsv } from "@/domain/csv";
import { guessColumns, readRows, type ReadRow } from "@/domain/import-rows";
import type { ClientNames } from "@/server/imports";
import { Problem } from "@/ui/notice";
import { CheckStep, type Chosen } from "./check-step";
import styles from "./import.module.css";
import { PastImports, type PastRow } from "./past-imports";

const MOST_ROWS = 5000;
/** Well under what next.config.ts lets an action take, because names can grow on the next step. */
const MOST_BYTES_SENT = 900_000;
const MOST_FILE_BYTES = 2_000_000;
const TOO_BIG = "This file is too big to bring in at once. Split it into smaller files and bring in each one.";

const bytesOf = (rows: ReadRow[]) => new Blob([JSON.stringify(rows)]).size;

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
  // Which way round the dates are isn't settled yet, and a date read the wrong way shrinks its row to a problem.
  const dayFirstRows = readRows(cells, columns, { dayFirst: true });
  if ([rows, dayFirstRows].some((read) => bytesOf(read) > MOST_BYTES_SENT)) throw new Error(TOO_BIG);
  return { name: file.name, cells, columns };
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
