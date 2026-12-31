import type { Metadata } from "next";
import { asUser } from "@/db/client";
import { addDays, localDate } from "@/domain/time";
import { weekFrom, weekGrid, weekHeadline } from "@/domain/week";
import { now as clock } from "@/server/clock";
import { daysOf } from "@/server/days";
import { requireMember } from "@/server/member";
import { PageTop } from "@/ui/page-top";
import { WeekLinks } from "@/ui/week-links";
import { TimeTabs } from "./time-tabs";
import tabs from "./time-tabs.module.css";
import { WeekGrid } from "./week-grid";
import { WeekPicture } from "./week-picture";

export const metadata: Metadata = { title: "Time" };

export default async function TimePage({ searchParams }: PageProps<"/time">) {
  const member = await requireMember();
  const now = clock();
  const today = localDate(now, member.timezone);
  const monday = weekFrom((await searchParams).week, today);

  const days = await asUser(member.userId, (tx) => daysOf(tx, member, monday, addDays(monday, 6), now));
  const week = weekGrid(days);

  return (
    <main>
      <PageTop
        here="/time"
        title={weekHeadline(week, monday, today, member.currency)}
        action={
          <div className={tabs.aside}>
            <TimeTabs here="Week" />
            <WeekLinks path="/time" monday={monday} today={today} />
          </div>
        }
      >
        <WeekPicture days={days} today={today} currency={member.currency} />
      </PageTop>
      <WeekGrid key={monday} week={week} today={today} currency={member.currency} showMoney={member.canManage} />
    </main>
  );
}
