import type { CSSProperties } from "react";
import { dueLine } from "@/domain/due";
import { formatMoney } from "@/domain/money";
import { formatDate } from "@/domain/time";
import { Link } from "@/ui/link";
import type { Unpaid } from "./money-actions";
import { dueOn, lateBy } from "./money-words";
import s from "./due-picture.module.css";

/** A block's width in hundredths of the line, while there is room for every day's. */
const BLOCK_WIDTH = 13;
/** A tick further right than this would have its date cut off. */
const LAST_TICK = 94;

const at = (left: number) => ({ "--left": `${left}%` }) as CSSProperties;

/** Unpaid invoices on the days they are due, each as tall as what is left to pay. */
export function DuePicture({ unpaid, today }: { unpaid: Unpaid[]; today: string }) {
  const days = new Set(unpaid.map((invoice) => invoice.dueDate)).size;
  const width = Math.min(BLOCK_WIDTH, 100 / days);
  const { stacks, ticks, todayLeft } = dueLine(unpaid, today, width);
  const largest = Math.max(...unpaid.map((invoice) => invoice.balanceCents));

  const stack = ({ dueDate, rows, left }: (typeof stacks)[number]) => (
    <ul key={dueDate} data-stack className={s.stack} style={{ ...at(left), width: `var(--block, ${width}%)` }}>
      {rows.map((invoice) => (
        <li key={invoice.id}>
          <Link href={`/money/${invoice.id}`} className={s.block}>
            <span className={s.words}>
              <span>{invoice.client.name}</span>
              <b>{formatMoney(invoice.balanceCents, invoice.currency)}</b>
              {invoice.state === "late" ? (
                <span className={s.late}>{lateBy(dueDate, today)}</span>
              ) : (
                <span className={s.when}>{dueOn(dueDate, today)}</span>
              )}
            </span>
            <i
              className={s.bar}
              style={
                {
                  "--size": invoice.balanceCents / largest,
                  background: `var(--${invoice.client.color})`,
                } as CSSProperties
              }
            />
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <div className={s.line} role="group" aria-label="When it is due">
      {ticks
        .filter((tick) => tick.left <= LAST_TICK)
        .map((tick) => (
          <span key={tick.date} className={s.tick} style={at(tick.left)} aria-hidden="true">
            {formatDate(tick.date)}
          </span>
        ))}
      {stacks.filter((due) => due.dueDate < today).map(stack)}
      <span className={s.today} style={at(todayLeft)}>
        Today
      </span>
      {stacks.filter((due) => due.dueDate >= today).map(stack)}
    </div>
  );
}
