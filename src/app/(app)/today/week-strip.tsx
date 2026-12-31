import Link from "next/link";
import { dayTotals, EVEN, type Block, type DayBlocks } from "@/domain/day";
import { formatMoney } from "@/domain/money";
import { formatDate, formatMinutes } from "@/domain/time";
import styles from "./week-strip.module.css";

const FROM = 8 * 60 + 15;
const SPAN = 9.25 * 60;

type Props = { days: DayBlocks[]; shown: string; today: string; currency: string; topRateCents: number };

/** The week as small pictures of each day. Choosing one shows it above. */
export function WeekStrip({ days, shown, today, currency, topRateCents }: Props) {
  const seen = days.filter((day, i) => i < 5 || day.blocks.length > 0 || day.date === shown);
  return (
    <ul className={styles.week} style={{ gridTemplateColumns: `repeat(${seen.length}, 1fr)` }}>
      {seen.map((day) => {
        const { minutes, cents } = dayTotals(day.blocks);
        const inside = (
          <>
            <Mini blocks={day.blocks} topRateCents={topRateCents} />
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
                scroll={false}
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

function Mini({ blocks, topRateCents }: { blocks: Block[]; topRateCents: number }) {
  return (
    <span className={styles.mini}>
      {blocks.map((block) =>
        block.kind === "planned" ? null : (
          <i
            key={block.id}
            className={block.kind === "missing" ? styles.missing : undefined}
            style={{
              left: `${(Math.max(0, (block.start ?? FROM) - FROM) / SPAN) * 100}%`,
              width: `${(block.minutes / SPAN) * 100}%`,
              height: `${(topRateCents ? Math.max(0.3, block.rateCents / topRateCents) : EVEN) * 84}%`,
              background: block.kind === "missing" ? undefined : `var(--${block.color})`,
            }}
          />
        ),
      )}
    </span>
  );
}
