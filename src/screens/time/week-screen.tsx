import { useCallback } from "react";
import { daysOf } from "@/data/days";
import type { Tx } from "@/data/db";
import type { Me } from "@/data/me";
import { timeProjects } from "@/data/time";
import { addDays, localDate } from "@/domain/time";
import { weekFrom, weekGrid, weekHeadline } from "@/domain/week";
import { useLoad } from "@/ui/app";
import { PageTop } from "@/ui/page-top";
import { Unread } from "@/ui/unread";
import { WeekLinks } from "@/ui/week-links";
import { TimeTabs } from "./time-tabs";
import tabs from "./time-tabs.module.css";
import { WeekGrid } from "./week-grid";
import { WeekPicture } from "./week-picture";

async function load(tx: Tx, me: Me, now: Date, asked: string | null) {
  const today = localDate(now, me.timezone);
  const monday = weekFrom(asked, today);
  const days = await daysOf(tx, me, monday, addDays(monday, 6), now);
  return { today, monday, days, currency: me.currency, week: weekGrid(days), projects: await timeProjects(tx) };
}

export function WeekScreen({ params }: { params: URLSearchParams }) {
  const asked = params.get("week");
  const { data, problem } = useLoad(useCallback((tx: Tx, me: Me, now: Date) => load(tx, me, now, asked), [asked]));
  if (!data) return <Unread here="/time" problem={problem} />;
  const { today, monday, days, currency, week, projects } = data;
  return (
    <main>
      <PageTop
        here="/time"
        title={weekHeadline(week, monday, today, currency)}
        action={
          <div className={tabs.aside}>
            <TimeTabs here="Week" />
            <WeekLinks path="/time" monday={monday} today={today} />
          </div>
        }
      >
        <WeekPicture days={days} today={today} currency={currency} />
      </PageTop>
      <WeekGrid key={monday} week={week} today={today} currency={currency} projects={projects} />
    </main>
  );
}
