"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { EVEN } from "@/domain/day";
import { choiceBetween, daysOfChoice, PICTURE_DAYS, type Chosen, type PictureWeek } from "@/domain/log-picture";
import { daysName, writeView, type LogView } from "@/domain/log-view";
import { addDays, formatDate, formatMinutes } from "@/domain/time";
import styles from "./log-picture.module.css";

type Props = {
  weeks: PictureWeek[];
  start: string;
  today: string;
  view: LogView;
  /** Null when the days asked for aren't on the picture. */
  chosen: Chosen | null;
};

type Edge = "first" | "last";
/** What a drag is moving: one edge, or a new choice from the day it began on. */
type Drag = { edge: Edge | null; anchor: number; byWeek: boolean; moved: boolean };

/** Under this many pixels to a day, a finger can only mean a week. */
const NARROW_DAY = 8;
const LAST = PICTURE_DAYS - 1;
const PAUSE = 500;

const percent = (days: number) => `${(days / PICTURE_DAYS) * 100}%`;

/**
 * Thirteen weeks, as wide as the time and as tall as the rate. Drag across it to choose days, or
 * move either edge with a finger or the arrow keys.
 */
export function LogPicture({ weeks, start, today, view, chosen }: Props) {
  const router = useRouter();
  const area = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [choice, setChoice] = useState(chosen);
  const asked = `${start} ${view.from} ${view.to}`;
  const [shown, setShown] = useState(asked);
  if (asked !== shown) {
    setShown(asked);
    setChoice(chosen);
  }
  useEffect(() => () => clearTimeout(wait.current), []);

  /** An edge nobody moved keeps the day it had, which may be off the picture. */
  const show = (next: Chosen) => {
    const days = daysOfChoice(next, start, today);
    if (chosen && next.first === chosen.first && next.last !== chosen.last) days.from = view.from ?? days.from;
    if (chosen && next.last === chosen.last && next.first !== chosen.first) days.to = view.to;
    const query = writeView({ ...view, span: null, ...days });
    router.push(`/time/log?${query}` as Route, { scroll: false });
  };

  const dayAt = (event: PointerEvent) => {
    const box = area.current?.getBoundingClientRect();
    if (!box) return 0;
    return Math.min(LAST, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * PICTURE_DAYS)));
  };

  const begin = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !area.current) return;
    const edge = (event.target as HTMLElement).dataset.edge as Edge | undefined;
    const byWeek = area.current.getBoundingClientRect().width / PICTURE_DAYS < NARROW_DAY;
    const anchor = edge && choice ? choice[edge === "first" ? "last" : "first"] : dayAt(event);
    drag.current = { edge: edge ?? null, anchor, byWeek, moved: false };
    area.current.setPointerCapture(event.pointerId);
  };
  const move = (event: PointerEvent) => {
    const { current } = drag;
    if (!current) return;
    const day = dayAt(event);
    if (!current.moved && !current.edge && Math.abs(day - current.anchor) < 1) return;
    current.moved = true;
    setChoice(choiceBetween(current.anchor, day, current.byWeek));
  };
  const end = (event: PointerEvent) => {
    const { current } = drag;
    drag.current = null;
    if (!current) return;
    if (current.moved) return choice ? show(choice) : undefined;
    if (current.edge) return;
    // A press that goes nowhere chooses the week it is on.
    const week = choiceBetween(dayAt(event), dayAt(event), true);
    setChoice(week);
    show(week);
  };
  const cancel = () => {
    drag.current = null;
    setChoice(chosen);
  };

  const onKey = (edge: Edge) => (event: KeyboardEvent) => {
    const by = stepOf(event);
    if (by === null || !choice) return;
    event.preventDefault();
    const [low, high] = edge === "first" ? [0, choice.last] : [choice.first, LAST];
    const next = { ...choice, [edge]: Math.min(high, Math.max(low, choice[edge] + by)) };
    setChoice(next);
    clearTimeout(wait.current);
    wait.current = setTimeout(() => show(next), PAUSE);
  };

  const moved = choice?.first !== chosen?.first || choice?.last !== chosen?.last;
  const tallest = Math.max(0, ...weeks.flatMap((week) => week.shares.map((s) => s.cents / s.minutes)));
  const longest = Math.max(1, ...weeks.map((week) => week.shares.reduce((sum, s) => sum + s.minutes, 0)));

  return (
    <div className={styles.picture}>
      <div
        ref={area}
        className={styles.area}
        onPointerDown={begin}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={cancel}
      >
        <ol className={styles.weeks}>
          {weeks.map((week, i) => (
            <li key={week.monday} className={touches(choice, i) ? undefined : styles.off}>
              <span>{formatDate(week.monday)}</span>
              {week.shares.map((share) => (
                <i
                  key={share.clientId}
                  title={`${share.clientName}, ${formatMinutes(share.minutes)}`}
                  style={{
                    width: `${(share.minutes / longest) * 100}%`,
                    height: `${heightOf(share.cents / share.minutes, tallest) * 100}%`,
                    background: `var(--${share.color})`,
                  }}
                />
              ))}
              <span className="visually-hidden">{weekWords(week)}</span>
            </li>
          ))}
        </ol>
        {choice ? (
          <div
            className={styles.choice}
            style={{ left: percent(choice.first), width: percent(choice.last - choice.first + 1) }}
          >
            {(["first", "last"] as const).map((edge) => (
              <button
                key={edge}
                type="button"
                role="slider"
                data-edge={edge}
                className={styles[edge]}
                aria-label={edge === "first" ? "First day shown" : "Last day shown"}
                aria-valuemin={edge === "first" ? 0 : choice.first}
                aria-valuemax={edge === "first" ? choice.last : LAST}
                aria-valuenow={choice[edge]}
                aria-valuetext={formatDate(addDays(start, choice[edge]), "long")}
                onKeyDown={onKey(edge)}
              />
            ))}
          </div>
        ) : null}
      </div>
      <p className={styles.days}>
        <b>{daysName(moved && choice ? daysOfChoice(choice, start, today) : view, today)}</b>{" "}
        <span>Drag across the weeks to choose days.</span>
      </p>
    </div>
  );
}

const touches = (choice: Chosen | null, week: number) =>
  choice !== null && choice.first < (week + 1) * 7 && choice.last >= week * 7;

/** Time nobody pays for is a low step. With no rates to compare at all, every block is as tall. */
const heightOf = (rate: number, tallest: number) =>
  tallest ? Math.max(rate ? 0.24 : 0.06, (rate / tallest) * 0.8) : EVEN;

const weekWords = ({ shares }: PictureWeek) =>
  shares.length
    ? shares.map((share) => `${share.clientName} ${formatMinutes(share.minutes)}`).join(", ")
    : "Nothing logged";

function stepOf({ key, shiftKey }: KeyboardEvent): number | null {
  switch (key) {
    case "ArrowLeft":
    case "ArrowDown":
      return shiftKey ? -7 : -1;
    case "ArrowRight":
    case "ArrowUp":
      return shiftKey ? 7 : 1;
    case "PageDown":
      return -7;
    case "PageUp":
      return 7;
    case "Home":
      return -PICTURE_DAYS;
    case "End":
      return PICTURE_DAYS;
    default:
      return null;
  }
}
