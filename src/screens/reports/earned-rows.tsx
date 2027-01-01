import { hourOf } from "@/data/reports/earned";
import type { EarnedRow } from "@/data/reports/grouping";
import { formatMoney } from "@/domain/money";
import { formatMinutes } from "@/domain/time";
import { Link } from "@/ui/link";
import s from "./earned.module.css";

/** One row for each client, project or month, with a bar as long as what it earned. */
export function EarnedRows({ rows, currency }: { rows: EarnedRow[]; currency: string }) {
  const most = Math.max(1, ...rows.map((row) => row.earnedCents));
  return (
    <ul>
      {rows.map((row) => (
        <Row key={row.key} row={row} share={Math.max(0, row.earnedCents / most)} currency={currency} />
      ))}
    </ul>
  );
}

function Row({ row, share, currency }: { row: EarnedRow; share: number; currency: string }) {
  const { name, detail, color, href, minutes, billableMinutes, earnedCents, billedCents, paidCents } = row;
  const hour = hourOf(row);
  const say = (cents: number) => formatMoney(cents, currency);
  return (
    <li className={s.row}>
      <span className={s.who}>
        {href ? <Link href={href}>{name}</Link> : <b>{name}</b>}
        {detail ? <small>{detail}</small> : null}
      </span>
      <span className={s.track}>
        <i style={{ width: `${share * 100}%`, background: `var(--${color ?? "rule"})` }} />
      </span>
      <span className={s.hours}>{hoursOf(minutes, billableMinutes)}</span>
      <span className={s.rate}>{hour ? `${say(Math.round(hour / 100) * 100)} an hour` : ""}</span>
      <span className={s.billed}>{say(billedCents)} billed</span>
      <span className={s.paid}>{say(paidCents)} paid</span>
      <span className={s.earned}>
        <b>{say(earnedCents)}</b> earned
      </span>
    </li>
  );
}

function hoursOf(minutes: number, billableMinutes: number): string {
  if (!minutes) return "No hours";
  const all = formatMinutes(minutes);
  return billableMinutes < minutes ? `${all}, ${formatMinutes(billableMinutes)} billable` : `${all} hours`;
}
