import { useState } from "react";
import { Button } from "@/ui/button";
import { Link } from "@/ui/link";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { SHOWS, writeView, type LogView, type Show } from "@/domain/log-view";
import type { SavedView } from "@/data/saved-views";
import type { LogTotals } from "@/data/time-log";
import { downloadLog } from "./actions";
import { SavedViewButton } from "./saved-view-button";
import styles from "./log-tabs.module.css";

const NAMES: Record<Show, string> = {
  typed: "Typed by hand",
  billable: "Billable",
  unbillable: "Not billable",
  billed: "Billed",
  unbilled: "Not billed",
};

type Props = { view: LogView; counts: LogTotals["counts"]; saved: SavedView[] };

/** The log cut one way, with how many there are, and the saved views. */
export function LogTabs({ view, counts, saved }: Props) {
  const [file, setFile] = useState<{ query: string; place: string } | null>(null);
  const { run, busy, error } = useAction();
  const query = writeView(view);
  const link = (show: Show | null) => `/time/log?${writeView({ ...view, show })}`;
  const open = saved.find((one) => one.query === query);
  /** Everything the log shows, not only the part that is loaded, as a file for a spreadsheet. */
  const download = () =>
    run(
      () => downloadLog(view),
      (place) => setFile({ query, place }),
    );
  return (
    <div className={styles.row}>
      <nav className={styles.tabs} aria-label="Which time">
        <Link href={link(null)} aria-current={view.show ? undefined : "page"}>
          Everything {counts.all}
        </Link>
        {SHOWS.map((show) => (
          <Link key={show} href={link(show)} aria-current={view.show === show ? "page" : undefined}>
            {NAMES[show]} {counts[show]}
          </Link>
        ))}
      </nav>
      <div className={styles.keep}>
        <Button look="text" disabled={busy} onClick={download}>
          Download
        </Button>
        <SavedViewButton query={query} open={open} />
      </div>
      {file?.query === query && !error ? (
        <div className={styles.saved} role="status">
          <span>Saved as {file.place}</span>
        </div>
      ) : null}
      <Problem>{error}</Problem>
      {saved.length ? (
        <nav className={styles.saved} aria-label="Your saved views">
          <span>Your views</span>
          {saved.map((one) => (
            <Link key={one.id} href={`/time/log?${one.query}`} aria-current={one === open ? "page" : undefined}>
              {one.name}
            </Link>
          ))}
        </nav>
      ) : null}
    </div>
  );
}
