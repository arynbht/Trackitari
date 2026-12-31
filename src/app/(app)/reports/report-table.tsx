import Link from "next/link";
import { formatMoney } from "@/domain/money";
import type { PeriodName } from "@/domain/period";
import { formatMinutes } from "@/domain/time";
import type { Grouping, ReportRow } from "@/server/reports";
import { Empty } from "@/ui/notice";
import styles from "./reports.module.css";

const PERIOD_LABELS: Record<PeriodName, string> = {
  "this-week": "This week",
  "last-week": "Last week",
  "this-month": "This month",
  "last-month": "Last month",
  "this-quarter": "This quarter",
  "this-year": "This year",
};

const GROUPING_LABELS: Record<Grouping, string> = {
  client: "By client",
  project: "By project",
  person: "By person",
};

/** What an hour earned is an average, so it is read to the nearest dollar. */
const perHour = (cents: number, currency: string) => formatMoney(Math.round(cents / 100) * 100, currency);

export function headline(rows: ReportRow[], period: PeriodName, currency: string, canManage: boolean): string {
  const when = PERIOD_LABELS[period].toLowerCase();
  const minutes = rows.reduce((sum, row) => sum + row.minutes, 0);
  const cents = rows.reduce((sum, row) => sum + row.earnedCents, 0);
  if (!minutes) return `No time logged ${when}.`;
  if (!canManage) return `${formatMinutes(minutes)} logged ${when}.`;
  if (!cents) return `${formatMinutes(minutes)} logged ${when}, and none of it earned money.`;
  const hour = perHour((cents * 60) / minutes, currency);
  return `${formatMoney(cents, currency)} earned ${when}, ${hour} for every hour worked.`;
}

type Props = { rows: ReportRow[]; period: PeriodName; by: Grouping; currency: string; canManage: boolean };

export function ReportTable({ rows, period, by, currency, canManage }: Props) {
  const size = (row: ReportRow) => (canManage ? row.earnedCents : row.minutes);
  const most = Math.max(1, ...rows.map(size));
  return (
    <section className={styles.report}>
      <div className={styles.choose}>
        <nav aria-label="Period">
          {Object.entries(PERIOD_LABELS).map(([name, label]) => (
            <Link key={name} href={`/reports?period=${name}&by=${by}`} aria-current={name === period || undefined}>
              {label}
            </Link>
          ))}
        </nav>
        <nav aria-label="Grouping">
          {Object.entries(GROUPING_LABELS).map(([name, label]) => (
            <Link key={name} href={`/reports?period=${period}&by=${name}`} aria-current={name === by || undefined}>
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
          <a className={styles.action} href={`/reports/export?period=${period}&by=${by}`} download>
            Download as CSV
          </a>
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
    </section>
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
            background: `var(--${row.color ?? "deep"})`,
          }}
        />
      </span>
      <span className={styles.hours}>
        {formatMinutes(row.minutes)}
        {row.billableMinutes < row.minutes ? `, ${formatMinutes(row.billableMinutes)} billable` : " hours"}
      </span>
      {showMoney ? (
        <>
          <span className={styles.rate}>{perHour(row.hourCents, currency)} an hour</span>
          <span className={styles.invoiced}>{formatMoney(row.invoicedCents, currency)} invoiced</span>
          <span className={styles.earned}>
            <b>{formatMoney(row.earnedCents, currency)}</b> earned
          </span>
        </>
      ) : null}
    </li>
  );
}
