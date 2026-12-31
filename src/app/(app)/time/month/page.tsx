import type { Metadata, Route } from "next";
import Link from "next/link";
import { asUser } from "@/db/client";
import { monthBeside, monthDays, monthFrom, monthGrid, monthHeadline, monthName } from "@/domain/month";
import { localDate } from "@/domain/time";
import { now as clock } from "@/server/clock";
import { daysOf } from "@/server/days";
import { requireMember } from "@/server/member";
import { PageTop } from "@/ui/page-top";
import { TimeTabs } from "../time-tabs";
import tabs from "../time-tabs.module.css";
import { MonthCalendar } from "./month-calendar";
import styles from "./month.module.css";

export const metadata: Metadata = { title: "Month" };

export default async function MonthPage({ searchParams }: PageProps<"/time/month">) {
  const member = await requireMember();
  const now = clock();
  const today = localDate(now, member.timezone);
  const month = monthFrom((await searchParams).month, today);
  const { from, to } = monthDays(month);
  const weeks = monthGrid(await asUser(member.userId, (tx) => daysOf(tx, member, from, to, now)), month);

  return (
    <main>
      <PageTop
        here="/time"
        title={monthHeadline(weeks, month, today, member.currency)}
        action={
          <div className={tabs.aside}>
            <TimeTabs here="Month" />
            <MonthLinks month={month} today={today} />
          </div>
        }
      />
      <MonthCalendar weeks={weeks} today={today} currency={member.currency} showMoney={member.canManage} />
    </main>
  );
}

function MonthLinks({ month, today }: { month: string; today: string }) {
  const link = (to: string) => `/time/month?month=${to}` as Route;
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
