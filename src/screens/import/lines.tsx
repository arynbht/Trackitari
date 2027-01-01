import { useState } from "react";
import { Button } from "@/ui/button";
import s from "./import.module.css";

export const counted = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

/** A row of the file, by the number a spreadsheet gives it. */
export type Line = { line: number; text: string };

const SHOWN_AT_FIRST = 20;

export function Lines({ lines, label }: { lines: Line[]; label: string }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className={s.lines} aria-label={label}>
        {(all ? lines : lines.slice(0, SHOWN_AT_FIRST)).map(({ line, text }) => (
          <li key={line}>
            <b>Line {line}</b>
            <span>{text}</span>
          </li>
        ))}
      </ul>
      {!all && lines.length > SHOWN_AT_FIRST ? (
        <Button look="text" className={s.tap} onClick={() => setAll(true)}>
          Show all {counted(lines.length, "line")}
        </Button>
      ) : null}
    </>
  );
}

type Read = { line: number } | { line: number; problems: string[] };

export const problemLines = (rows: Read[]): Line[] =>
  rows.flatMap((row) => ("problems" in row ? [{ line: row.line, text: `${row.problems.join(". ")}.` }] : []));

/** The rows that can't come in, each with everything that is wrong with it. */
export function BadRows({ lines }: { lines: Line[] }) {
  if (!lines.length) return null;
  const one = lines.length === 1;
  return (
    <>
      <p className={s.wrong}>
        {one ? "1 row has a problem" : `${counted(lines.length, "row")} have problems`} and will be left out. To bring{" "}
        {one ? "it" : "them"} in, fix the file and choose it again.
      </p>
      <Lines lines={lines} label="Rows with a problem" />
    </>
  );
}
