"use client";

import { useRef, useState, type CSSProperties } from "react";
import { EVEN, pictureOf, type DayBlocks } from "@/domain/day";
import { formatClock } from "@/domain/time";
import { EntryDialog, type Editing } from "../_time/entry-dialog";
import { BlockShape } from "./block-shape";
import { Captions } from "./captions";
import styles from "./day-view.module.css";
import { useMinute } from "./use-minute";

type Props = {
  day: DayBlocks;
  currency: string;
  /** The highest hourly rate this week, so two days can be compared by eye. */
  topRateCents: number;
  /** Minutes after midnight right now, when the day shown is today. */
  nowMinute: number | null;
  /** False in the sample workspace, where the clock stands still. */
  ticking: boolean;
  /** Whether Claude may write a note from commits here. */
  writesNotes?: boolean;
};

const PHONE_PX = 1.8;

const hourName = (minute: number) => `${Math.floor(minute / 60) % 12 || 12} ${minute % 1440 < 720 ? "am" : "pm"}`;

export function DayView({ day, currency, topRateCents, nowMinute, ticking, writesNotes = false }: Props) {
  const minute = useMinute(nowMinute, ticking);
  const [editing, setEditing] = useState<Editing | null>(null);
  const shapes = useRef<HTMLDivElement>(null);
  const passed = (minute ?? 0) - (nowMinute ?? 0);
  const picture = pictureOf(
    day.blocks.map((block) => (block.kind === "running" ? { ...block, minutes: block.minutes + passed } : block)),
    minute,
  );
  const { from, to } = picture;
  const hiddenByClock = (hour: number) => minute !== null && hour > minute && hour < minute + 23;

  // The same numbers place a block on a wide screen, where the day runs across, and on a phone,
  // where it runs down. The stylesheet picks.
  const place = (start: number, end = start, rateCents = 0) =>
    ({
      "--at": `${((start - from) / (to - from)) * 100}%`,
      "--long": `${((end - start) / (to - from)) * 100}%`,
      "--at-px": `${(start - from) * PHONE_PX}px`,
      "--long-px": `${(end - start) * PHONE_PX}px`,
      "--tall": topRateCents ? Math.max(0.3, rateCents / topRateCents) : EVEN,
    }) as CSSProperties;

  return (
    <div className={styles.picture}>
      <div className="field">
        <div ref={shapes} className={styles.day} style={{ "--day-px": `${(to - from) * PHONE_PX}px` } as CSSProperties}>
          {picture.hours.map((hour) => (
            <div key={hour} className={styles.tick} style={place(hour)}>
              {hiddenByClock(hour) ? null : <span>{hourName(hour)}</span>}
            </div>
          ))}
          {picture.looseFrom === null ? null : (
            <div className={styles.tick} style={place(picture.looseFrom)}>
              <span>No set time</span>
            </div>
          )}
          {picture.blocks.map((block) => (
            <BlockShape
              key={block.id}
              block={block}
              currency={currency}
              commits={day.commits.filter((m) => m >= block.from && m <= block.to)}
              style={place(block.from, block.to, block.rateCents)}
              onOpen={() => setEditing({ kind: "entry", date: day.date, block })}
            />
          ))}
          {minute === null ? null : (
            <div className={styles.now} style={place(minute)}>
              <span>{formatClock(minute)}</span>
            </div>
          )}
        </div>
      </div>
      <Captions
        blocks={picture.blocks}
        shapes={shapes}
        date={day.date}
        isToday={nowMinute !== null}
        commits={writesNotes ? day.commits : []}
        onEdit={setEditing}
      />
      <EntryDialog editing={editing} onClose={() => setEditing(null)} />
    </div>
  );
}
