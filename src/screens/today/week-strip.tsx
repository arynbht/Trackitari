import { Link } from "@/ui/link";
import { dayTotals, EVEN, picturesOf, type DayBlocks, type Placed } from "@/domain/day";
import { formatMoney } from "@/domain/money";
import { formatDate, formatMinutes } from "@/domain/time";
import styles from "./week-strip.module.css";

type Props = { days: DayBlocks[]; shown: string; today: string; currency: string; topRateCents: number };

/** The week as small pictures of each day. Choosing one shows it above. */
export function WeekStrip({ days, shown, today, currency, topRateCents }: Props) {
  const seen = days.filter((day, i) => i < 5 || day.blocks.length > 0 || day.date === shown);
  const {
    from,
    to,
    days: placed,
  } = picturesOf(seen.map(({ blocks }) => blocks.filter(({ kind }) => kind !== "planned")));
  return (
    <ul className={styles.week} style={{ gridTemplateColumns: `repeat(${seen.length}, 1fr)` }}>
      {seen.map((day, index) => {
        const { minutes, cents } = dayTotals(day.blocks);
        const inside = (
          <>
            <Mini blocks={placed[index] ?? []} from={from} to={to} topRateCents={topRateCents} />
            <b>
              <span>{formatDate(day.date, "weekday")}</span>
              <span>{minutes ? formatMinutes(minutes) : ""}</span>
            </b>
            <small>{cents ? formatMoney(Math.round(cents / 100) * 100, currency) : ""}</small>
          </>
        );
        return (
          <li key={day.date}>
            {day.date > today ? (
              <div className={`${styles.day} ${styles.ahead}`}>{inside}</div>
            ) : (
              <Link
                className={styles.day}
                href={day.date === today ? "/today" : `/today?day=${day.date}`}
                aria-current={day.date === shown ? "date" : undefined}
                aria-label={`${formatDate(day.date, "long")}, ${formatMinutes(minutes)}`}
              >
                {inside}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

type MiniProps = { blocks: Placed[]; from: number; to: number; topRateCents: number };

function Mini({ blocks, from, to, topRateCents }: MiniProps) {
  return (
    <span className={styles.mini}>
      {blocks.map((block) => (
        <i
          key={block.id}
          className={block.kind === "missing" ? styles.missing : undefined}
          style={{
            left: `${((block.from - from) / (to - from)) * 100}%`,
            width: `${((block.to - block.from) / (to - from)) * 100}%`,
            height: `${(topRateCents ? Math.max(0.3, block.rateCents / topRateCents) : EVEN) * 84}%`,
            background: block.kind === "missing" ? undefined : `var(--${block.color})`,
          }}
        />
      ))}
    </span>
  );
}
