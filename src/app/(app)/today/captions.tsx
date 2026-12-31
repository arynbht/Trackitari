"use client";

import { useLayoutEffect, useRef, useState, useTransition, type CSSProperties, type RefObject } from "react";
import type { Placed } from "@/domain/day";
import { formatMinutes } from "@/domain/time";
import type { Result } from "@/server/action";
import { Button } from "@/ui/button";
import { Problem } from "@/ui/notice";
import { accept, dismiss, stop } from "../_time/actions";
import type { Editing } from "../_time/entry-dialog";
import { writeNote } from "./actions";
import styles from "./captions.module.css";
import { placeCaptions, type Layout } from "./place-captions";

type Props = {
  blocks: Placed[];
  shapes: RefObject<HTMLDivElement | null>;
  date: string;
  isToday: boolean;
  /** When there were commits a note may be written from. */
  commits: number[];
  onEdit: (editing: Editing) => void;
};

type Run = (work: () => Promise<Result<unknown>>) => void;

/** What each block was, under it, with a line up to it. Turns into a list when they don't fit. */
export function Captions({ blocks, shapes, date, isToday, commits, onEdit }: Props) {
  const area = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<Layout | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, startWork] = useTransition();
  const told = blocks.filter((block) => block.kind !== "planned");
  const shape = told.map((b) => `${b.id} ${b.from} ${b.to} ${b.kind}`).join();

  useLayoutEffect(() => {
    const place = () => {
      if (area.current && shapes.current) setLayout(placeCaptions(area.current, shapes.current));
    };
    const watcher = new ResizeObserver(place);
    if (shapes.current) watcher.observe(shapes.current);
    place();
    void document.fonts.ready.then(place);
    return () => watcher.disconnect();
  }, [shape, shapes]);

  const run: Run = (work) =>
    startWork(async () => {
      const result = await work();
      setError(result.ok ? null : result.error);
    });

  return (
    <div className={styles.under}>
      <svg className={styles.lines} aria-hidden="true">
        {layout?.paths.map((path) => (
          <path key={path} d={path} />
        ))}
      </svg>
      <div
        ref={area}
        className={layout?.kind === "list" ? styles.list : styles.captions}
        style={{ height: layout?.height }}
      >
        {told.map((block) => (
          <div key={block.id} data-caption={block.id} className={styles.caption} style={layout?.styles[block.id]}>
            <CaptionText block={block} />
            <CaptionActions
              block={block}
              working={working}
              run={run}
              canWrite={commits.some((minute) => minute >= block.from && minute <= block.to)}
            />
          </div>
        ))}
        {told.some((block) => block.kind === "running") ? null : (
          <NextStep
            empty={told.length === 0}
            isToday={isToday}
            style={layout?.styles.next}
            onEdit={() => onEdit(isToday ? { kind: "timer" } : { kind: "new", date })}
          />
        )}
      </div>
      <Problem>{error}</Problem>
    </div>
  );
}

function CaptionText({ block }: { block: Placed }) {
  if (block.kind === "missing") {
    return (
      <>
        <b>{block.minutes} minutes with no client</b>
        <p>
          {block.source}: “{block.note}.”
        </p>
      </>
    );
  }
  return (
    <>
      <b>{block.kind === "running" ? "Running now" : block.clientName}</b>
      <p>{block.note || block.task?.name || block.projectName}</p>
      <small>{block.billed ? "On an invoice" : block.source}</small>
    </>
  );
}

type ActionsProps = { block: Placed; working: boolean; run: Run; canWrite: boolean };

function CaptionActions({ block, working, run, canWrite }: ActionsProps) {
  if (block.kind === "running") {
    return (
      <div className={styles.actions}>
        <Button disabled={working} onClick={() => run(() => stop(null))}>
          Stop at {formatMinutes(block.minutes)}
        </Button>
      </div>
    );
  }
  if (block.kind !== "missing") return null;
  return (
    <div className={styles.actions}>
      {block.projectId ? (
        <Button look="main" disabled={working} onClick={() => run(() => accept({ id: block.id }))}>
          Add to {block.clientName.split(" ")[0]}
        </Button>
      ) : null}
      <Button disabled={working} onClick={() => run(() => dismiss(block.id))}>
        It was a break
      </Button>
      {canWrite ? (
        <Button look="text" disabled={working} onClick={() => run(() => writeNote(block.id))}>
          Write the note
        </Button>
      ) : null}
    </div>
  );
}

type NextStepProps = { empty: boolean; isToday: boolean; style: CSSProperties | undefined; onEdit: () => void };

/** With no timer running, the one thing to do next. */
function NextStep({ empty, isToday, style, onEdit }: NextStepProps) {
  const [title, text, action] = isToday
    ? [
        empty ? "Your day starts here" : "Nothing is running",
        empty ? "Start a timer, or type what you did in the box." : "Start a timer for what you do next.",
        "Start a timer",
      ]
    : [empty ? "Nothing logged this day" : "Something missing?", "Add what you remember.", "Add time"];
  return (
    <div data-caption="next" className={styles.caption} style={style}>
      <b>{title}</b>
      <p>{text}</p>
      <div className={styles.actions}>
        <Button onClick={onEdit}>{action}</Button>
      </div>
    </div>
  );
}
