import type { Route } from "next";
import Link from "next/link";
import type { MonthDay, MonthWeek } from "@/domain/month";
import { formatMoney } from "@/domain/money";
import { addDays, formatDate, formatMinutes } from "@/domain/time";
import styles from "./month.module.css";

type Props = { weeks: MonthWeek[]; today: string; currency: string; showMoney: boolean };

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** A month by day, with each day's hours as a bar in its clients' colours. Every day opens. */
export function MonthCalendar({ weeks, today, currency, showMoney }: Props) {
  const longest = Math.max(1, ...weeks.flatMap((week) => week.days.map((day) => day.minutes)));
  return (
    <div className={styles.sheet}>
      <div className={styles.names} aria-hidden="true">
        {WEEKDAYS.map((name) => (
          <span key={name}>{name}</span>
        ))}
        <span>Week</span>
      </div>
      <ol>
        {weeks.map((week) => (
          <li key={week.monday}>
            <ol className={styles.week}>
              {week.days.map((day) => (
                <Day
                  key={day.date}
                  day={day}
                  today={today}
                  longest={longest}
                  worth={showMoney && day.cents ? formatMoney(day.cents, currency) : null}
                />
              ))}
              <li className={styles.total}>
                <Total week={week} today={today} worth={showMoney ? formatMoney(week.cents, currency) : null} />
              </li>
            </ol>
          </li>
        ))}
      </ol>
    </div>
  );
}

type DayProps = { day: MonthDay; today: string; longest: number; worth: string | null };

function Day({ day, today, longest, worth }: DayProps) {
  const { date, inMonth, minutes, shares } = day;
  const number = Number(date.slice(8));
  const inside = (
    <>
      <span className={styles.number}>{number === 1 || (!inMonth && number > 27) ? formatDate(date) : number}</span>
      {minutes ? (
        <>
          <b>{formatMinutes(minutes)}</b>
          {worth ? <small>{worth}</small> : null}
          <span className={styles.bar} style={{ width: `${(minutes / longest) * 100}%` }}>
            {shares.map((share) => (
              <i
                key={share.clientName}
                title={`${share.clientName}, ${formatMinutes(share.minutes)}`}
                style={{ flexGrow: share.minutes, background: `var(--${share.color})` }}
              />
            ))}
          </span>
        </>
      ) : null}
    </>
  );
  const look = `${styles.day} ${inMonth ? "" : styles.outside} ${date === today ? styles.today : ""}`;
  if (date > today) return <li className={look}>{inside}</li>;
  const said = minutes
    ? [formatMinutes(minutes), worth, ...shares.map((share) => share.clientName)]
    : ["nothing logged"];
  return (
    <li className={look}>
      <Link
        href={(date === today ? "/today" : `/today?day=${date}`) as Route}
        aria-current={date === today ? "date" : undefined}
        aria-label={`${formatDate(date, "long")}, ${said.filter(Boolean).join(", ")}`}
      >
        {inside}
      </Link>
    </li>
  );
}

function Total({ week, today, worth }: { week: MonthWeek; today: string; worth: string | null }) {
  if (week.monday > today) return null;
  const last = week.days.filter((day) => day.inMonth).at(-1)?.date ?? addDays(week.monday, 6);
  return (
    <Link
      href={`/time?week=${week.monday}`}
      aria-label={`The week to ${formatDate(last)}, ${formatMinutes(week.minutes)}${worth ? `, ${worth}` : ""}`}
    >
      <span className={styles.weekName}>Week of {formatDate(week.monday)}</span>
      <b>{formatMinutes(week.minutes)}</b>
      {worth ? <small>{worth}</small> : null}
    </Link>
  );
}
