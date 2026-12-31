import type { Route } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { dueLine } from "@/domain/due";
import { formatMoney } from "@/domain/money";
import { daysBetween, formatDate } from "@/domain/time";
import type { InvoiceRow } from "@/server/invoices";
import styles from "./due-picture.module.css";
import { lateness } from "./words";

/** A block's width, in hundredths of the line. */
const WIDTH = 13;

/** Every unpaid invoice stands on the day it is due, as tall as what is left to pay. */
export function DuePicture({ rows, today, currency }: { rows: InvoiceRow[]; today: string; currency: string }) {
  const { stacks, ticks, todayLeft } = dueLine(rows, today, WIDTH);
  const most = Math.max(...stacks.map((s) => s.cents));
  return (
    <div className={styles.picture}>
      <div className={styles.days} aria-hidden="true">
        {ticks.map(({ date, left }) => (
          <span key={date} style={{ left: `${left}%` }}>
            {formatDate(date)}
          </span>
        ))}
        <b style={{ left: `${todayLeft}%` }}>Today</b>
      </div>
      <ol className={styles.stacks}>
        {stacks.map((stack) => (
          <li
            key={stack.dueDate}
            style={
              { "--left": `${stack.left}%`, "--width": `${WIDTH}%`, "--tall": stack.cents / most } as CSSProperties
            }
          >
            <span className={stack.dueDate < today ? styles.late : styles.due}>
              {stack.dueDate < today ? lateness(daysBetween(stack.dueDate, today)) : `Due ${formatDate(stack.dueDate)}`}
            </span>
            {stack.rows.map((row) => (
              <Link
                key={row.id}
                href={`/money/${row.id}` as Route}
                className={styles.block}
                style={{ flexGrow: row.balanceCents, background: `var(--${row.color})` }}
              >
                <span>{row.clientName}</span>
                <b>{formatMoney(row.balanceCents, currency)}</b>
              </Link>
            ))}
          </li>
        ))}
      </ol>
    </div>
  );
}
