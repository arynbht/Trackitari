import type { Metadata } from "next";
import { cookies } from "next/headers";
import { after } from "next/server";
import { z } from "zod";
import { asUser } from "@/db/client";
import { dayTotals } from "@/domain/day";
import { formatMoney } from "@/domain/money";
import { addDays, formatDate, formatMinutes, localDate, minuteOfDay, weekStart } from "@/domain/time";
import { now as clock } from "@/server/clock";
import { daysOf } from "@/server/days";
import { env } from "@/server/env";
import { freshen } from "@/server/freshen";
import { requireMember } from "@/server/member";
import { GUIDE_COOKIE, setupGuide } from "@/server/setup-guide";
import { openProjects, timerFromAnotherDay } from "@/server/time";
import { lateInvoices, unbilledByClient } from "@/server/unbilled";
import { writesNotes } from "@/server/work-note";
import { PageTop } from "@/ui/page-top";
import { DayView } from "./day-view";
import { headline } from "./headline";
import { OvernightTimer } from "./overnight-timer";
import { QuickAdd } from "./quick-add";
import { SetupGuide } from "./setup-guide";
import styles from "./today.module.css";
import { UnbilledList } from "./unbilled";
import { WeekStrip } from "./week-strip";

export const metadata: Metadata = { title: "Today" };

export default async function TodayPage({ searchParams }: PageProps<"/today">) {
  const member = await requireMember();
  const now = clock();
  after(() => freshen(member, now));
  const today = localDate(now, member.timezone);
  const asked = z.iso.date().safeParse((await searchParams).day);
  const shown = asked.success && asked.data <= today ? asked.data : today;
  const monday = weekStart(shown);

  const hidden = (await cookies()).get(GUIDE_COOKIE)?.value === member.workspaceId;

  const { days, projects, unbilled, late, overnight, guide, notes } = await asUser(member.userId, async (tx) => ({
    days: await daysOf(tx, member, monday, addDays(monday, 6), now),
    projects: await openProjects(tx, member),
    unbilled: member.canManage ? await unbilledByClient(tx, member.workspaceId) : null,
    late: member.canManage ? await lateInvoices(tx, member.workspaceId, today) : [],
    overnight: await timerFromAnotherDay(tx, member, today),
    guide: hidden ? null : await setupGuide(tx, member),
    notes: await writesNotes(tx, member),
  }));

  const day = days.find((d) => d.date === shown) ?? { date: shown, blocks: [], commits: [] };
  const topRateCents = Math.max(0, ...days.flatMap((d) => d.blocks.map((b) => b.rateCents)));
  const totals = dayTotals(day.blocks);
  const when = shown === today ? "today" : `on ${formatDate(shown, "long").split(",")[0]}`;

  return (
    <main>
      <PageTop
        here="/today"
        {...headline(totals, when, member.currency)}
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
        currency={member.currency}
        topRateCents={topRateCents}
        nowMinute={shown === today ? minuteOfDay(now, member.timezone) : null}
        ticking={!env.demo}
        writesNotes={notes}
      />
      <div className={styles.low}>
        <section>
          <h2 className={styles.heading}>
            <span>{weekStart(today) === monday ? "This week" : `Week of ${formatDate(monday)}`}</span>
            <WeekTotal days={days} currency={member.currency} />
          </h2>
          <WeekStrip days={days} shown={shown} today={today} currency={member.currency} topRateCents={topRateCents} />
        </section>
        {unbilled ? (
          <section>
            <h2 className={styles.heading}>
              <span>Not billed yet</span>
              <span>
                {formatMoney(
                  unbilled.reduce((sum, row) => sum + row.cents, 0),
                  member.currency,
                )}
              </span>
            </h2>
            <UnbilledList rows={unbilled} late={late} currency={member.currency} />
          </section>
        ) : null}
      </div>
    </main>
  );
}

function WeekTotal({ days, currency }: { days: { blocks: Parameters<typeof dayTotals>[0] }[]; currency: string }) {
  const { minutes, cents } = dayTotals(days.flatMap((d) => d.blocks));
  return (
    <span>
      {formatMinutes(minutes)}
      {cents ? `, ${formatMoney(cents, currency)}` : ""}
    </span>
  );
}
