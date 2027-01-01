import type { CSSProperties } from "react";
import { longMonth, shortMonth, type PictureMonth } from "@/domain/expense";
import { formatMoney } from "@/domain/money";
import { Link } from "@/ui/link";
import styles from "./year-picture.module.css";

type Props = {
  months: PictureMonth[];
  /** The month that is shown by itself. */
  chosen: string | null;
  today: string;
  currency: string;
};

/** Twelve months, each as tall as what was spent in it. Pressing one shows only that month. */
export function YearPicture({ months, chosen, today, currency }: Props) {
  return (
    <ol className={styles.year} aria-label="Months">
      {months.map((month) => (
        <li key={month.month} style={{ "--tall": month.tall } as CSSProperties}>
          {month.month > today.slice(0, 7) ? (
            <span className={styles.name}>{shortMonth(month.month)}</span>
          ) : (
            <Month month={month} chosen={month.month === chosen} currency={currency} />
          )}
        </li>
      ))}
    </ol>
  );
}

type MonthProps = { month: PictureMonth; chosen: boolean; currency: string };

function Month({ month: { month, cents, parts }, chosen, currency }: MonthProps) {
  const spent = cents ? formatMoney(Math.round(cents / 100) * 100, currency) : null;
  return (
    <Link
      href={`/money/expenses?when=${chosen ? month.slice(0, 4) : month}`}
      className={styles.month}
      aria-current={chosen ? "true" : undefined}
      aria-label={`${longMonth(month)}, ${spent ?? "nothing spent"}`}
    >
      <span className={styles.name}>{shortMonth(month)}</span>
      {spent ? <b>{spent}</b> : null}
      <span className={styles.bar}>
        {parts.map(({ color, share }) => (
          <i key={color} style={{ flexGrow: share, background: color ? `var(--${color})` : "var(--pale)" }} />
        ))}
      </span>
    </Link>
  );
}
