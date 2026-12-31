import { useCallback } from "react";
import type { Tx } from "@/data/db";
import { daysOf } from "@/data/days";
import type { Me } from "@/data/me";
import { monthBeside, monthDays, monthFrom, monthGrid, monthHeadline, monthName } from "@/domain/month";
import { localDate } from "@/domain/time";
import { useLoad } from "@/ui/app";
import { Link } from "@/ui/link";
import { PageTop } from "@/ui/page-top";
import { Unread } from "@/ui/unread";
import { TimeTabs } from "../time-tabs";
import tabs from "../time-tabs.module.css";
import { MonthCalendar } from "./month-calendar";
import styles from "./month.module.css";

async function load(tx: Tx, me: Me, now: Date, asked: string | null) {
  const today = localDate(now, me.timezone);
  const month = monthFrom(asked, today);
  const { from, to } = monthDays(month);
  return { today, month, currency: me.currency, weeks: monthGrid(await daysOf(tx, me, from, to, now), month) };
}

export function MonthScreen({ params }: { params: URLSearchParams }) {
  const asked = params.get("month");
  const { data, problem } = useLoad(useCallback((tx: Tx, me: Me, now: Date) => load(tx, me, now, asked), [asked]));
  if (!data) return <Unread here="/time" problem={problem} />;
  const { today, month, currency, weeks } = data;
  return (
    <main>
      <PageTop
        here="/time"
        title={monthHeadline(weeks, month, today, currency)}
        action={
          <div className={tabs.aside}>
            <TimeTabs here="Month" />
            <MonthLinks month={month} today={today} />
          </div>
        }
      />
      <MonthCalendar weeks={weeks} today={today} currency={currency} />
    </main>
  );
}

function MonthLinks({ month, today }: { month: string; today: string }) {
  const link = (to: string) => `/time/month?month=${to}`;
  return (
    <nav className={styles.months} aria-label="Months">
      <Link href={link(monthBeside(month, -1))}>Previous month</Link>
      <span>{monthName(month, today)}</span>
      {month < today.slice(0, 7) ? (
        <Link href={link(monthBeside(month, 1))}>Next month</Link>
      ) : (
        <span role="link" aria-disabled="true">
          Next month
        </span>
      )}
    </nav>
  );
}
