import type { Route } from "next";
import Link from "next/link";
import { formatMoney } from "@/domain/money";
import type { Period } from "@/domain/period";
import { saySpan, spanQuery, type Span } from "@/domain/span";
import { formatMinutes } from "@/domain/time";
import { HOW_EARNED, type Grouping, type ReportRow } from "@/server/reports";
import { Empty } from "@/ui/notice";
import { ReportFoot } from "./foot";
import styles from "./reports.module.css";
import { When } from "./when";

const GROUPING_LABELS: Record<Grouping, string> = {
  client: "By client",
  project: "By project",
  person: "By person",
};

/** What an hour earned is an average, so it is read to the nearest dollar. */
const perHour = (cents: number, currency: string) => formatMoney(Math.round(cents / 100) * 100, currency);

/** The two days matter only when the period has no name. */
const NO_DAYS: Period = { from: "", to: "" };

export function headline(
  rows: ReportRow[],
  period: Span["period"],
  currency: string,
  canManage: boolean,
  days = NO_DAYS,
): string {
  const when = saySpan({ period, ...days });
  const minutes = rows.reduce((sum, row) => sum + row.minutes, 0);
  const cents = rows.reduce((sum, row) => sum + row.earnedCents, 0);
  if (!minutes && !cents) return `No time logged ${when}.`;
  if (!canManage) return `${formatMinutes(minutes)} logged ${when}.`;
  if (!cents) return `${formatMinutes(minutes)} logged ${when}, and none of it earned money.`;
  if (!minutes) return `${formatMoney(cents, currency)} earned ${when}, on fixed prices.`;
  const hour = perHour((cents * 60) / minutes, currency);
  return `${formatMoney(cents, currency)} earned ${when}, ${hour} for every hour worked.`;
}

type Props = {
  rows: ReportRow[];
  period: Span["period"];
  days?: Period;
  by: Grouping;
  currency: string;
  canManage: boolean;
};

export function ReportTable({ rows, period, days = NO_DAYS, by, currency, canManage }: Props) {
  const span: Span = { period, ...days };
  const size = (row: ReportRow) => (canManage ? row.earnedCents : row.minutes);
  const most = Math.max(1, ...rows.map(size));
  return (
    <>
      <div className={styles.choose}>
        <When path="/reports" span={span} keep={{ by }} />
        <nav aria-label="Grouping">
          {Object.entries(GROUPING_LABELS).map(([name, label]) => (
            <Link
              key={name}
              href={`/reports?${spanQuery(span)}&by=${name}` as Route}
              aria-current={name === by || undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
      </div>
      {rows.length ? (
        <>
          <ul className={styles.rows}>
            {rows.map((row) => (
              <Row key={row.id} row={row} share={size(row) / most} currency={currency} showMoney={canManage} />
            ))}
          </ul>
          <ReportFoot about={canManage ? [HOW_EARNED] : []} query={`${spanQuery(span)}&by=${by}`} />
        </>
      ) : (
        <Empty
          action={
            <Link className={styles.action} href="/today">
              Log time
            </Link>
          }
        >
          Finished time shows up here.
        </Empty>
      )}
    </>
  );
}

type RowProps = { row: ReportRow; share: number; currency: string; showMoney: boolean };

function Row({ row, share, currency, showMoney }: RowProps) {
  return (
    <li className={styles.row}>
      <span className={styles.who}>
        <b>{row.name}</b>
        {row.detail ? <small>{row.detail}</small> : null}
      </span>
      <span className={styles.track}>
        <i
          style={{
            width: `${share * 100}%`,
            background: `var(--${row.color ?? "rule"})`,
          }}
        />
      </span>
      <span className={styles.hours}>
        {formatMinutes(row.minutes)}
        {row.billableMinutes < row.minutes ? `, ${formatMinutes(row.billableMinutes)} billable` : " hours"}
      </span>
      {showMoney ? (
        <>
          <span className={styles.rate}>{row.minutes ? `${perHour(row.hourCents, currency)} an hour` : ""}</span>
          <span className={styles.invoiced}>{formatMoney(row.invoicedCents, currency)} invoiced</span>
          <span className={styles.earned}>
            <b>{formatMoney(row.earnedCents, currency)}</b> earned
          </span>
        </>
      ) : null}
    </li>
  );
}
