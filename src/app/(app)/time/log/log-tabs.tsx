import type { Route } from "next";
import Link from "next/link";
import { SHOWS, writeView, type LogView, type Show } from "@/domain/log-view";
import type { SavedView } from "@/server/saved-views";
import type { LogTotals } from "@/server/time-log";
import { SavedViewButton } from "./saved-view-button";
import styles from "./log-tabs.module.css";

const NAMES: Record<Show, string> = {
  unbilled: "Not billed",
  waiting: "Needs approval",
  billed: "On an invoice",
  typed: "Typed by hand",
  billable: "Billable",
  unbillable: "Not billable",
};

const FOR_MANAGERS: Show[] = ["unbilled", "billed"];

type Props = { view: LogView; counts: LogTotals["counts"]; saved: SavedView[]; canManage: boolean };

/** The log cut one way, with how many there are, and the person's own saved views. */
export function LogTabs({ view, counts, saved, canManage }: Props) {
  const query = writeView(view);
  const shows = SHOWS.filter((show) => canManage || !FOR_MANAGERS.includes(show));
  const link = (show: Show | null) => `/time/log?${writeView({ ...view, show })}` as Route;
  const open = saved.find((one) => one.query === query);
  return (
    <div className={styles.row}>
      <nav className={styles.tabs} aria-label="Which time">
        <Link href={link(null)} scroll={false} aria-current={view.show ? undefined : "page"}>
          Everything {counts.all}
        </Link>
        {shows.map((show) => (
          <Link key={show} href={link(show)} scroll={false} aria-current={view.show === show ? "page" : undefined}>
            {NAMES[show]} {counts[show]}
          </Link>
        ))}
      </nav>
      <div className={styles.keep}>
        {/* A file, not a page, so the browser fetches it. */}
        <a href={`/time/log/export?${query}`} download>
          Download
        </a>
        <SavedViewButton query={query} open={open} />
      </div>
      {saved.length ? (
        <nav className={styles.saved} aria-label="Your saved views">
          <span>Your views</span>
          {saved.map((one) => (
            <Link
              key={one.id}
              href={`/time/log?${one.query}` as Route}
              aria-current={one === open ? "page" : undefined}
            >
              {one.name}
            </Link>
          ))}
        </nav>
      ) : null}
    </div>
  );
}
