import type { Bin, BinSize } from "@/domain/bins";
import { formatMoney } from "@/domain/money";
import { formatDate } from "@/domain/time";
import styles from "./earned-picture.module.css";

type Props = { bins: Bin[]; size: BinSize; currency: string; label?: string };

const paid = (bin: Bin) => bin.parts.filter((part) => part.cents > 0);
const month = (date: string) => formatDate(date).split(" ")[0];

/**
 * A column for each day, week or month of the period: as tall as what it earned, in the clients' colours.
 * What a client got back has no colour to draw, so it only makes the column shorter.
 */
export function EarnedPicture({ bins, size, currency, label = `Earned each ${size}` }: Props) {
  const most = Math.max(1, ...bins.map((bin) => bin.cents));
  const best = bins.find((bin) => bin.cents === most);
  const every = size === "week" ? 4 : bins.length > 16 ? 7 : 1;
  return (
    <ol className={styles.picture} aria-label={label}>
      {bins.map((bin, i) => (
        <li key={bin.from} title={bin.cents ? formatMoney(bin.cents, currency) : undefined}>
          <span className="visually-hidden">
            {size === "month" ? month(bin.from) : formatDate(bin.from)}: {formatMoney(bin.cents, currency)}
          </span>
          <span
            className={styles.column}
            style={{ height: `${(Math.max(0, bin.cents) / most) * 100}%` }}
            aria-hidden="true"
          >
            {bin === best ? <b>{formatMoney(Math.round(bin.cents / 100) * 100, currency)}</b> : null}
            {paid(bin).map((part) => (
              <i key={part.clientId} style={{ flexGrow: part.cents, background: `var(--${part.color})` }} />
            ))}
          </span>
          <span className={styles.when} aria-hidden="true">
            {i % every === 0 ? (size === "month" ? month(bin.from) : formatDate(bin.from)) : ""}
          </span>
        </li>
      ))}
    </ol>
  );
}
