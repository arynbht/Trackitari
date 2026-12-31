import type { Metadata, Route } from "next";
import Link from "next/link";
import { z } from "zod";
import { asUser } from "@/db/client";
import { addDays, formatDate, localDate } from "@/domain/time";
import { now } from "@/server/clock";
import { dayInWords, dayOfReports, openBlockers, type DailyReport } from "@/server/daily-reports";
import { requireMember } from "@/server/member";
import { PageTop } from "@/ui/page-top";
import { TeamTabs } from "../team-tabs";
import { ReportForm } from "./report-form";
import { OpenBlockers, ReportRow } from "./report-rows";
import styles from "./reports.module.css";

export const metadata: Metadata = { title: "Daily reports" };

export default async function DailyReportsPage({ searchParams }: PageProps<"/team/reports">) {
  const member = await requireMember();
  const today = localDate(now(), member.timezone);
  const asked = z.iso.date().safeParse((await searchParams).day);
  const day = asked.success && asked.data >= "1970-01-01" && asked.data < today ? asked.data : today;
  const { mine, others, missing, earlier, blockers, logged } = await asUser(member.userId, async (tx) => ({
    ...(await dayOfReports(tx, member, day)),
    blockers: await openBlockers(tx, member),
    logged: await dayInWords(tx, member, day),
  }));
  const isToday = day === today;
  const file = `/reports/export?report=daily&from=${addDays(day, -14)}&to=${day}`;

  return (
    <main>
      <PageTop
        here="/team"
        title={headline(blockers, member.canManage)}
        attention={mine || !isToday ? undefined : "Today's report isn't written yet."}
        action={<DayLinks day={day} today={today} />}
      />
      <TeamTabs here="/team/reports" />
      {blockers.length ? (
        <section className={styles.section}>
          <h2>{member.canManage ? "In someone's way" : "In your way"}</h2>
          <OpenBlockers blockers={blockers} />
        </section>
      ) : null}
      <section className={styles.section}>
        <h2>{isToday ? "Your report for today" : `Your report for ${formatDate(day, "long")}`}</h2>
        <ReportForm key={day} day={day} mine={mine} logged={logged} />
      </section>
      {others.length || missing.length ? (
        <section className={styles.section}>
          <h2>Everyone else {isToday ? "today" : `on ${formatDate(day, "long")}`}</h2>
          <ul>
            {others.map((report) => (
              <ReportRow key={report.userId} report={report} title={report.name} />
            ))}
          </ul>
          {missing.length ? <p className={styles.missing}>Nothing yet from {missing.join(", ")}.</p> : null}
        </section>
      ) : null}
      <section className={styles.section}>
        <header className={styles.head}>
          <h2>The two weeks before</h2>
          <p>
            <a href={file} download>
              Download as CSV
            </a>
            <a href={`${file}&format=pdf`} download>
              Download as PDF
            </a>
          </p>
        </header>
        {earlier.length ? (
          <ul>
            {earlier.map((report) => (
              <ReportRow
                key={`${report.userId} ${report.day}`}
                report={report}
                title={member.canManage ? `${formatDate(report.day)}, ${report.name}` : formatDate(report.day)}
              />
            ))}
          </ul>
        ) : (
          <p className={styles.missing}>No reports in these days.</p>
        )}
      </section>
    </main>
  );
}

function headline(blockers: DailyReport[], canManage: boolean): string {
  if (!canManage) return blockers.length ? "Something is in your way." : "Nothing is in your way.";
  const stuck = [...new Set(blockers.map((report) => report.name))];
  if (!stuck.length) return "Nobody is stuck.";
  return stuck.length === 1 ? `${stuck[0]} is stuck.` : `${stuck.length} people are stuck.`;
}

/** Steps through the days up to today. */
function DayLinks({ day, today }: { day: string; today: string }) {
  const to = (date: string) => `/team/reports?day=${date}` as Route;
  return (
    <nav className={styles.days} aria-label="Days">
      <Link href={to(addDays(day, -1))}>Day before</Link>
      <span>{formatDate(day)}</span>
      {day < today ? <Link href={to(addDays(day, 1))}>Day after</Link> : null}
    </nav>
  );
}
