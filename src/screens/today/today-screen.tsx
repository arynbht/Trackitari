import { useCallback } from "react";
import { z } from "zod";
import { budgetAlerts } from "@/data/budgets";
import { daysOf } from "@/data/days";
import type { Tx } from "@/data/db";
import type { Me } from "@/data/me";
import { whatWaits } from "@/data/reminders";
import { setupGuide } from "@/data/setup-guide";
import { targetOf } from "@/data/target";
import { openProjects, timerFromAnotherDay } from "@/data/time";
import { unbilledByClient } from "@/data/unbilled";
import { dayTotals } from "@/domain/day";
import { formatMoney } from "@/domain/money";
import { addDays, formatDate, formatMinutes, localDate, minuteOfDay, weekStart } from "@/domain/time";
import { app, useLoad } from "@/ui/app";
import { PageTop } from "@/ui/page-top";
import { Unread } from "@/ui/unread";
import { WeekTarget } from "../time/week-target";
import { BudgetAlerts } from "./budget-alerts";
import { DayView } from "./day-view";
import { headline } from "./headline";
import { OvernightTimer } from "./overnight-timer";
import { QuickAdd } from "./quick-add";
import { SetupGuide } from "./setup-guide";
import styles from "./today.module.css";
import { UnbilledList } from "./unbilled";
import { Waits } from "./waits";
import { WeekStrip } from "./week-strip";

async function load(tx: Tx, me: Me, now: Date, asked: string | null) {
  const today = localDate(now, me.timezone);
  const day = z.iso.date().safeParse(asked);
  const shown = day.success && day.data <= today ? day.data : today;
  const monday = weekStart(shown);
  return {
    today,
    shown,
    monday,
    currency: me.currency,
    nowMinute: shown === today ? minuteOfDay(now, me.timezone) : null,
    days: await daysOf(tx, me, monday, addDays(monday, 6), now),
    projects: await openProjects(tx),
    unbilled: await unbilledByClient(tx),
    overnight: await timerFromAnotherDay(tx, today),
    guide: await setupGuide(tx),
    budgets: await budgetAlerts(tx, me, now),
    waiting: await whatWaits(tx, me, now),
    target: await targetOf(tx, monday),
  };
}

export function TodayScreen({ params }: { params: URLSearchParams }) {
  const asked = params.get("day");
  const { data, problem } = useLoad(useCallback((tx: Tx, me: Me, now: Date) => load(tx, me, now, asked), [asked]));
  if (!data) return <Unread here="/today" problem={problem} />;
  const { today, shown, monday, currency, nowMinute, days, projects, unbilled, overnight, guide, waiting } = data;

  const day = days.find((d) => d.date === shown) ?? { date: shown, blocks: [], commits: [] };
  const topRateCents = Math.max(0, ...days.flatMap((d) => d.blocks.map((b) => b.rateCents)));
  const totals = dayTotals(day.blocks);
  const { minutes, cents } = dayTotals(days.flatMap((d) => d.blocks));
  const when = shown === today ? "today" : `on ${formatDate(shown, "long").split(",")[0]}`;

  return (
    <main>
      <PageTop
        here="/today"
        {...headline(totals, when, currency)}
        action={
          totals.cents ? (
            <p className={styles.key}>
              Wider is longer, taller is a higher rate, so the area is what you earned. Dots are commits.
            </p>
          ) : null
        }
      />
      <QuickAdd date={shown} example={`45m call with ${projects[0]?.clientName.split(" ")[0] ?? "a client"} at 2`} />
      {overnight ? <OvernightTimer date={overnight.workDate} /> : null}
      {guide ? <SetupGuide steps={guide} /> : null}
      <DayView
        key={shown}
        day={day}
        currency={currency}
        topRateCents={topRateCents}
        nowMinute={nowMinute}
        ticking={!app().sample}
      />
      <BudgetAlerts alerts={data.budgets} />
      {shown === today ? <Waits waiting={waiting} today={today} currency={currency} /> : null}
      <div className={styles.low}>
        <section>
          <h2 className={styles.heading}>
            <span>{weekStart(today) === monday ? "This week" : `Week of ${formatDate(monday)}`}</span>
            <span>
              {formatMinutes(minutes)}
              {cents ? `, ${formatMoney(cents, currency)}` : ""}
            </span>
          </h2>
          <WeekStrip days={days} shown={shown} today={today} currency={currency} topRateCents={topRateCents} />
          <WeekTarget {...{ monday, today, minutes, cents, currency }} target={data.target} />
        </section>
        <section>
          <h2 className={styles.heading}>
            <span>Not billed yet</span>
            <span>
              {formatMoney(
                unbilled.reduce((sum, row) => sum + row.cents, 0),
                currency,
              )}
            </span>
          </h2>
          <UnbilledList rows={unbilled} currency={currency} />
        </section>
      </div>
    </main>
  );
}
