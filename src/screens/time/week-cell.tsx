import { useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { hoursProblem, parseHours } from "@/domain/hours";
import { whyLocked } from "@/domain/locked";
import { formatMinutes } from "@/domain/time";
import type { Cell } from "@/domain/week";
import type { Result } from "@/data/refusal";
import { cellAt, nextCell } from "./cell-focus";
import styles from "./week-grid.module.css";

type Props = {
  cell: Cell;
  /** "Harbor Dental, Online booking, Monday" */
  name: string;
  row: number;
  column: number;
  onOpen: () => void;
  /** Saves typed hours. Null when something else, such as a window that asks for a note, takes over. */
  onType: (minutes: number) => Promise<Result<unknown>> | null;
  onProblem: (words: string | null) => void;
};

const TYPES_HOURS = /^[\d.,:]$/;

const RUNNING = "This timer is still running. Stop it first.";

/** Why typing can't change a cell, or null. Several entries are opened instead, so nothing is guessed. */
function readOnly({ blocks }: Cell): string | null {
  const [only, ...more] = blocks;
  if (!only || more.length) return null;
  return only.kind === "running" ? RUNNING : whyLocked(only);
}

const lockedName = ({ blocks }: Cell) => {
  if (!blocks.length || !blocks.every((block) => whyLocked(block))) return "";
  return ", on an invoice";
};

/** One project's hours on one day. Typing replaces them, and clicking opens what they are made of. */
export function WeekCell({ cell, name, row, column, onOpen, onType, onProblem }: Props) {
  const button = useRef<HTMLButtonElement>(null);
  const open = useRef(false);
  const [text, setText] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  /** What was typed, shown until this cell's time is read again. */
  const [soon, setSoon] = useState<{ cell: Cell; minutes: number } | null>(null);
  const minutes = soon?.cell === cell ? soon.minutes : cell.minutes;
  const lock = lockedName(cell);

  const begin = (first: string) => {
    const why = readOnly(cell);
    if (cell.blocks.length > 1) return onOpen();
    onProblem(why && `${name}: ${why}`);
    if (why) return;
    open.current = true;
    setWrong(false);
    setText(first);
  };
  const stop = () => {
    open.current = false;
    setText(null);
    setWrong(false);
  };
  const refuse = (typed: string, why: string) => {
    onProblem(`${name}: ${why}`);
    setText(typed);
    setWrong(true);
  };

  /** False when what is typed can't be saved, so the cell stays open. */
  const finish = (): boolean => {
    const typed = text?.trim() ?? "";
    const read = parseHours(typed);
    const why = hoursProblem(read);
    if (!typed || read === cell.minutes) {
      stop();
      return true;
    }
    if (why || read === null) {
      refuse(typed, why ?? "");
      return false;
    }
    stop();
    onProblem(null);
    const saving = onType(read);
    if (saving) {
      setSoon({ cell, minutes: read });
      void saving.then((result) => {
        if (result.ok) return;
        setSoon(null);
        refuse(typed, result.error);
      });
    }
    return true;
  };

  const onButtonKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const next = cellAt(event.currentTarget, event.key);
    if (next) next.focus();
    else if (TYPES_HOURS.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) begin(event.key);
    else return;
    event.preventDefault();
  };

  const onInputKey = (event: KeyboardEvent<HTMLInputElement>) => {
    const from = button.current;
    if (!from) return;
    if (event.key === "Escape") {
      stop();
      onProblem(null);
      from.focus();
      return;
    }
    const next = leavesTo(event, from);
    if (next === undefined) return;
    event.preventDefault();
    if (finish()) (next ?? from).focus();
  };

  const onBlur = (event: FocusEvent) => {
    if (open.current && event.relatedTarget !== button.current) finish();
  };

  const label = `${name}, ${minutes ? formatMinutes(minutes) : "add time"}${lock}`;
  return (
    <>
      <button
        ref={button}
        type="button"
        data-row={row}
        data-column={column}
        className={minutes ? `${styles.time} ${lock ? styles.locked : ""}` : styles.add}
        aria-label={label}
        tabIndex={text === null ? undefined : -1}
        onClick={() => (cell.blocks.length ? onOpen() : begin(""))}
        onKeyDown={onButtonKey}
      >
        {minutes ? formatMinutes(minutes) : "Add"}
      </button>
      {text === null ? null : (
        <input
          autoFocus={!wrong}
          className={styles.typing}
          aria-label={`${name}, hours`}
          aria-invalid={wrong || undefined}
          autoComplete="off"
          maxLength={12}
          value={text}
          onChange={(event) => {
            open.current = true;
            setText(event.target.value);
          }}
          onKeyDown={onInputKey}
          onBlur={onBlur}
        />
      )}
    </>
  );
}

/**
 * The cell a key goes to from a cell being typed in, null when there is none that way, and
 * undefined when the key is part of the typing. Left and right leave only from the ends of the text.
 */
function leavesTo(event: KeyboardEvent<HTMLInputElement>, from: HTMLElement): HTMLElement | null | undefined {
  const { key, shiftKey, currentTarget: input } = event;
  if (key === "Tab") return nextCell(from, shiftKey ? -1 : 1) ?? undefined;
  if (key === "Enter") return cellAt(from, "ArrowDown");
  if (key === "ArrowUp" || key === "ArrowDown") return cellAt(from, key);
  const caret = input.selectionStart === input.selectionEnd ? input.selectionStart : null;
  if (key === "ArrowLeft" && caret === 0) return cellAt(from, key) ?? undefined;
  if (key === "ArrowRight" && caret === input.value.length) return cellAt(from, key) ?? undefined;
  return undefined;
}
