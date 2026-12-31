import { useCallback } from "react";
import { z } from "zod";
import type { Tx } from "@/data/db";
import type { Me } from "@/data/me";
import { viewsOf } from "@/data/saved-views";
import { logChoices, logDays, logPicture, logTotals, onlyKnown } from "@/data/time-log";
import { chosenOn, pictureStart, pictureWeeks } from "@/domain/log-picture";
import { logHeadline, readView, writeView, type LogView } from "@/domain/log-view";
import { formatMoney } from "@/domain/money";
import { localDate } from "@/domain/time";
import { useLoad } from "@/ui/app";
import { Link } from "@/ui/link";
import { Empty } from "@/ui/notice";
import { PageTop } from "@/ui/page-top";
import { Unread } from "@/ui/unread";
import { TimeTabs } from "../time-tabs";
import { LogFilters } from "./log-filters";
import { LogList } from "./log-list";
import { LogPicture } from "./log-picture";
import { LogTabs } from "./log-tabs";
import styles from "./log.module.css";

const PART = 60;
const part = z.coerce.number().int().min(1).max(200).catch(1);

async function load(tx: Tx, me: Me, now: Date, address: URLSearchParams) {
  const params = Object.fromEntries(address);
  const today = localDate(now, me.timezone);
  const parts = part.parse(params.part);
  const choices = await logChoices(tx);
  const view = onlyKnown(readView(params, today), choices);
  const start = pictureStart(view.to, today);
  return {
    today,
    parts,
    view,
    choices,
    start,
    currency: me.currency,
    totals: await logTotals(tx, view),
    log: await logDays(tx, me, view, PART * parts),
    weeks: pictureWeeks(await logPicture(tx, view, start), start),
    saved: await viewsOf(tx),
  };
}

export function LogScreen({ params }: { params: URLSearchParams }) {
  const { data, problem } = useLoad(useCallback((tx: Tx, me: Me, now: Date) => load(tx, me, now, params), [params]));
  if (!data) return <Unread here="/time" problem={problem} />;
  const { today, parts, view, choices, start, currency, totals, log, weeks, saved } = data;
  const query = writeView(view);
  const loaded = log.days.reduce((sum, day) => sum + day.rows.length, 0);

  return (
    <main>
      <PageTop
        here="/time"
        title={logHeadline(totals.minutes, view, today)}
        attention={totals.unbilledCents ? `${formatMoney(totals.unbilledCents, currency)} of it isn’t billed.` : null}
        action={<TimeTabs here="Log" />}
      >
        <LogPicture weeks={weeks} start={start} today={today} view={view} chosen={chosenOn(view, start)} />
      </PageTop>
      <LogFilters view={view} choices={choices} today={today} />
      <LogTabs view={view} counts={totals.counts} saved={saved} />
      <div className={styles.sheet}>
        {log.days.length ? (
          <LogList key={query} days={log.days} totals={totals} currency={currency} />
        ) : (
          <NothingHere view={view} query={query} />
        )}
        {log.more ? (
          <p className={styles.earlier}>
            <Link href={`/time/log?${query ? `${query}&` : ""}part=${parts + 1}`}>Show earlier days</Link>
            <span>
              {loaded.toLocaleString("en-US")} of {totals.entries.toLocaleString("en-US")} are shown.
            </span>
          </p>
        ) : null}
      </div>
    </main>
  );
}

function NothingHere({ view, query }: { view: LogView; query: string }) {
  const everyDay = writeView({ ...view, span: "all", from: null, to: null });
  return (
    <Empty
      action={
        <span className={styles.ways}>
          {view.span === "all" ? null : <Link href={`/time/log?${everyDay}`}>Look on every day</Link>}
          {query ? <Link href="/time/log">Show the last two weeks</Link> : null}
        </span>
      }
    >
      {query ? "No time fits what you chose." : "Nothing is logged in the last two weeks."}
    </Empty>
  );
}
