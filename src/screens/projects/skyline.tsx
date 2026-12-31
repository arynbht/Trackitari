import type { CSSProperties, ReactNode } from "react";
import { monthName } from "@/domain/client-sky";
import type { ProjectSky, SkyBlock } from "@/domain/project-sky";
import { formatDate, formatMinutes } from "@/domain/time";
import styles from "./skyline.module.css";

type Props = {
  sky: ProjectSky;
  color: string;
  /** Said where the budget ends, such as "40:00 agreed". */
  limitSays: string;
  /** What the time that is left is worth. Null for a budget without hours. */
  restWorth: string | null;
  finished: boolean;
};

const YOURS = 0.78;

const place = (left: number, width: number, tall: number) =>
  ({ "--at": `${left}%`, "--long": `${width}%`, "--tall": tall }) as CSSProperties;

/** The project's hours side by side, week after week, against what was agreed. */
export function Skyline({ sky, color, limitSays, restWorth, finished }: Props) {
  const { ticks, blocks, rest, ahead, limit } = sky;
  return (
    <div className={styles.sky} style={{ "--colour": `var(--${color})` } as CSSProperties}>
      <div aria-hidden="true">
        {ticks.map(({ minutes, left }) => (
          <div key={minutes} className={styles.tick} style={place(left, 0, 0)}>
            <span>{minutes ? formatMinutes(minutes) : "Start"}</span>
          </div>
        ))}
      </div>
      <ol aria-label="Time on this project">
        {blocks.map((block) => (
          <Block key={block.key} block={block} by={sky.by} />
        ))}
        {rest ? (
          <li className={styles.rest} style={place(rest.left, rest.width, YOURS)}>
            <span className={styles.words}>
              <b>{formatMinutes(rest.minutes)}</b>
              <span>{finished ? "not used" : "left"}</span>
              {restWorth ? <span className={styles.worth}>worth {restWorth}</span> : null}
            </span>
          </li>
        ) : null}
        {ahead ? (
          <li
            className={`${styles.ahead} ${limit === null ? "" : styles.past}`}
            style={place(ahead.left, ahead.width, YOURS)}
          >
            <span className={styles.words}>
              <b>{formatMinutes(ahead.minutes)}</b>
              <span>{limit === null ? "still to do" : "over"}</span>
            </span>
          </li>
        ) : null}
      </ol>
      {limit === null ? null : <Mark at={limit}>{limitSays}</Mark>}
    </div>
  );
}

function Block({ block, by }: { block: SkyBlock; by: ProjectSky["by"] }) {
  const day = by === "month" ? monthName(block.from, true) : formatDate(block.from);
  const when = by === "month" ? `in ${day}` : `in the week of ${day}`;
  return (
    <li
      className={styles.block}
      style={place(block.left, block.width, block.tall)}
      title={`${formatMinutes(block.minutes)} ${when}`}
    >
      <span className={styles.words} aria-hidden="true">
        <b>{formatMinutes(block.minutes)}</b>
        <span>{day}</span>
      </span>
      <span className="visually-hidden">
        {formatMinutes(block.minutes)} {when}
      </span>
    </li>
  );
}

function Mark({ at, children }: { at: number; children: ReactNode }) {
  const looks = `${styles.mark} ${at < 40 ? styles.early : ""}`;
  return (
    <div className={looks} style={{ "--at": `${at}%` } as CSSProperties}>
      <span>{children}</span>
    </div>
  );
}
