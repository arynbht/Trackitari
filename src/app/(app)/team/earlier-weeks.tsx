"use client";

import Link from "next/link";
import { addDays, formatDate, formatMinutes } from "@/domain/time";
import type { PersonWeek } from "@/server/team-weeks";
import { Button } from "@/ui/button";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { approve, reopen } from "./actions";
import styles from "./earlier-weeks.module.css";

/** The weeks before the one shown, so hours that still wait for approval are never out of sight. */
export function EarlierWeeks({ weeks, canManage }: { weeks: PersonWeek[]; canManage: boolean }) {
  if (!weeks.length) return null;
  return (
    <section className={styles.earlier}>
      <header className={styles.head}>
        <h2>Earlier weeks</h2>
        <p>
          <a href="/reports/export?report=weeks" download>
            Download as CSV
          </a>
          <a href="/reports/export?report=weeks&format=pdf" download>
            Download as PDF
          </a>
        </p>
      </header>
      {[...Map.groupBy(weeks, (week) => week.monday)].map(([monday, people]) => (
        <div key={monday} className={styles.week}>
          <h3>
            <Link href={`/team?week=${monday}`}>
              {formatDate(monday)} to {formatDate(addDays(monday, 6))}
            </Link>
          </h3>
          <ul>
            {people.map((person) => (
              <WeekRow key={person.userId} week={person} canManage={canManage} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

function WeekRow({ week, canManage }: { week: PersonWeek; canManage: boolean }) {
  const { run, busy, error } = useAction();
  const { userId, monday, waitingMinutes } = week;
  return (
    <li className={styles.row}>
      <span>{week.name}</span>
      <b>{formatMinutes(week.minutes)}</b>
      <span className={styles.stands}>
        {waitingMinutes && canManage ? (
          <Button disabled={busy} onClick={() => run(() => approve({ userId, monday }))}>
            Approve {formatMinutes(waitingMinutes)}
          </Button>
        ) : (
          <span>{week.standing}</span>
        )}
        {week.canReopen ? (
          <Button look="text" disabled={busy} onClick={() => run(() => reopen({ userId, monday }))}>
            Reopen week
          </Button>
        ) : null}
      </span>
      <Problem>{error}</Problem>
    </li>
  );
}
