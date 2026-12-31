import { Link } from "@/ui/link";
import { EVEN, type Block, type DayBlocks } from "@/domain/day";
import { formatMoney } from "@/domain/money";
import { formatDate, formatMinutes } from "@/domain/time";
import styles from "./week-picture.module.css";

type Props = { days: DayBlocks[]; today: string; currency: string };

/**
 * The week as one skyline. Each day's blocks stand side by side, as wide as they took and as tall
 * as their rate, so a fuller day is wider and a better paid one is taller.
 */
export function WeekPicture({ days, today, currency }: Props) {
  const logged = days.map((day) => ({
    date: day.date,
    blocks: day.blocks.filter((b) => b.kind === "done" || b.kind === "running"),
  }));
  const all = logged.flatMap((day) => day.blocks);
  if (!all.length) return null;
  const longest = Math.max(...logged.map(({ blocks }) => blocks.reduce((sum, b) => sum + b.minutes, 0)));
  const top = Math.max(0, ...all.map((b) => b.rateCents));
  const tall = ({ rateCents }: Block) => (top ? Math.max(0.24, rateCents / top) : EVEN);
  const seen = logged.filter((day, i) => i < 5 || day.blocks.length);
  return (
    <ol className={styles.week}>
      {seen.map(({ date, blocks }) => (
        <li key={date} className={date === today ? styles.today : undefined}>
          <div className={styles.blocks}>
            {blocks.map((b) => (
              <i
                key={b.id}
                title={`${b.clientName}, ${formatMinutes(b.minutes)}${b.rateCents ? ` at ${formatMoney(b.rateCents, currency)}` : ""}`}
                style={{
                  width: `${(b.minutes / longest) * 100}%`,
                  height: `${tall(b) * 100}%`,
                  background: `var(--${b.color})`,
                }}
              />
            ))}
          </div>
          {date > today ? (
            <span className={styles.name}>{formatDate(date, "weekday")}</span>
          ) : (
            <Link className={styles.name} href={date === today ? "/today" : `/today?day=${date}`}>
              {date === today ? "Today" : formatDate(date, "weekday")}
            </Link>
          )}
        </li>
      ))}
    </ol>
  );
}
