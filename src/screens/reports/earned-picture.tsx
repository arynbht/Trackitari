import { binSize, earningBins, type Bin, type Earned } from "@/domain/bins";
import { monthName } from "@/domain/client-sky";
import { formatMoney } from "@/domain/money";
import type { Period } from "@/domain/period";
import { formatDate } from "@/domain/time";
import s from "./earned-picture.module.css";

type Props = { rows: Earned[]; days: Period; currency: string; label: string };

/**
 * A column for each day, week or month: as tall as what it came to, in the clients' colours. A sum
 * below zero has no colour to draw, so it only makes the column shorter.
 */
export function EarnedPicture({ rows, days: { from, to }, currency, label }: Props) {
  if (!rows.some((row) => row.cents > 0)) return null;
  const size = binSize(from, to);
  const bins = earningBins(rows, from, to);
  const most = Math.max(1, ...bins.map((bin) => bin.cents));
  const best = bins.findIndex((bin) => bin.cents === most);
  const nameOf = (bin: Bin) => (size === "month" ? monthName(bin.from) : formatDate(bin.from));
  const every = size === "week" ? 4 : bins.length > 16 ? 7 : 1;
  /* Eight days or more, each with its name, run into each other on a phone: there every other one is named. */
  const crowded = every === 1 && size !== "month" && bins.length > 7;
  return (
    <ol className={s.picture} aria-label={label}>
      {bins.map((bin, i) => (
        <li key={bin.from} title={bin.cents ? `${nameOf(bin)}: ${formatMoney(bin.cents, currency)}` : undefined}>
          <span className="visually-hidden">
            {nameOf(bin)}: {formatMoney(bin.cents, currency)}
          </span>
          <span
            className={s.column}
            style={{ height: `${(Math.max(0, bin.cents) / most) * 100}%` }}
            data-late={i > bins.length / 2 || undefined}
            aria-hidden="true"
          >
            {i === best ? <b>{formatMoney(Math.round(bin.cents / 100) * 100, currency)}</b> : null}
            {bin.parts
              .filter((part) => part.cents > 0)
              .map((part) => (
                <i key={part.clientId} style={{ flexGrow: part.cents, background: `var(--${part.color})` }} />
              ))}
          </span>
          <span className={s.when} data-between={(crowded && i % 2 === 1) || undefined} aria-hidden="true">
            {i % every === 0 ? nameOf(bin) : ""}
          </span>
        </li>
      ))}
    </ol>
  );
}
