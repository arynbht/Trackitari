import type { Metadata, Route } from "next";
import Link from "next/link";
import { z } from "zod";
import { asUser } from "@/db/client";
import { chosenOn, pictureStart, pictureWeeks } from "@/domain/log-picture";
import { logHeadline, readView, writeView } from "@/domain/log-view";
import { formatMoney } from "@/domain/money";
import { localDate } from "@/domain/time";
import { now } from "@/server/clock";
import { requireMember } from "@/server/member";
import { viewsOf } from "@/server/saved-views";
import { logChoices, logDays, logPicture, logTotals, onlyKnown } from "@/server/time-log";
import { Empty } from "@/ui/notice";
import { PageTop } from "@/ui/page-top";
import { TimeTabs } from "../time-tabs";
import { LogFilters } from "./log-filters";
import { LogList } from "./log-list";
import { LogPicture } from "./log-picture";
import { LogTabs } from "./log-tabs";
import styles from "./log.module.css";

export const metadata: Metadata = { title: "Time log" };

const PART = 60;
const part = z.coerce.number().int().min(1).max(200).catch(1);

export default async function LogPage({ searchParams }: PageProps<"/time/log">) {
  const member = await requireMember();
  const params = await searchParams;
  const today = localDate(now(), member.timezone);
  const parts = part.parse(params.part);

  const { view, choices, totals, log, start, shares, saved } = await asUser(member.userId, async (tx) => {
    const choices = await logChoices(tx, member);
    const view = onlyKnown(readView(params, today, member.canManage), choices);
    const start = pictureStart(view.to, today);
    return {
      view,
      choices,
      start,
      totals: await logTotals(tx, member, view),
      log: await logDays(tx, member, view, PART * parts),
      shares: await logPicture(tx, member, view, start),
      saved: await viewsOf(tx, member),
    };
  });
  const query = writeView(view);
  const loaded = log.days.reduce((sum, day) => sum + day.rows.length, 0);

  return (
    <main>
      <PageTop
        here="/time"
        title={logHeadline(totals.minutes, view, today)}
        attention={
          totals.unbilledCents ? `${formatMoney(totals.unbilledCents, member.currency)} of it isn’t billed.` : null
        }
        action={<TimeTabs here="Log" />}
      >
        <LogPicture
          weeks={pictureWeeks(shares, start)}
          start={start}
          today={today}
          view={view}
          chosen={chosenOn(view, start)}
        />
      </PageTop>
      <LogFilters view={view} choices={choices} today={today} />
      <LogTabs view={view} counts={totals.counts} saved={saved} canManage={member.canManage} />
      <div className={styles.sheet}>
        {log.days.length ? (
          <LogList
            key={query}
            days={log.days}
            totals={totals}
            currency={member.currency}
            canManage={member.canManage}
            showWho={choices.people.length > 1}
          />
        ) : (
          <Empty
            action={
              <span className={styles.ways}>
                {view.span === "all" ? null : (
                  <Link href={logHref({ ...view, span: "all", from: null, to: null })}>Look on every day</Link>
                )}
                {query ? <Link href="/time/log">Show the last two weeks</Link> : null}
              </span>
            }
          >
            {query ? "No time fits what you chose." : "Nothing is logged in the last two weeks."}
          </Empty>
        )}
        {log.more ? (
          <p className={styles.earlier}>
            <Link href={`/time/log?${query ? `${query}&` : ""}part=${parts + 1}` as Route} scroll={false}>
              Show earlier days
            </Link>
            <span>
              {loaded.toLocaleString("en-US")} of {totals.entries.toLocaleString("en-US")} are shown.
            </span>
          </p>
        ) : null}
      </div>
    </main>
  );
}

const logHref = (view: Parameters<typeof writeView>[0]) => `/time/log?${writeView(view)}` as Route;
