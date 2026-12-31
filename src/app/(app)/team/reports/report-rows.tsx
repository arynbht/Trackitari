"use client";

import { formatDate } from "@/domain/time";
import type { DailyReport } from "@/server/daily-reports";
import { Button } from "@/ui/button";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { sort } from "./actions";
import styles from "./reports.module.css";

/** What is in someone's way, and the one button that says it no longer is. */
export function Blocker({ report, title }: { report: DailyReport; title: string }) {
  const { run, busy, error } = useAction();
  const { userId, day, sorted } = report;
  return (
    <div className={styles.blocker}>
      <p>
        <b>{title}</b>
        <span>{report.blocked}</span>
      </p>
      <Button
        look={sorted ? "text" : "second"}
        disabled={busy}
        onClick={() => run(() => sort({ userId, day, sorted: !sorted }))}
      >
        {sorted ? "Not sorted after all" : "Mark as sorted"}
      </Button>
      <Problem>{error}</Problem>
    </div>
  );
}

/** Everything that still blocks someone, whichever day they wrote it. */
export const OpenBlockers = ({ blockers }: { blockers: DailyReport[] }) =>
  blockers.map((report) => (
    <Blocker
      key={`${report.userId} ${report.day}`}
      report={report}
      title={`${report.name}, ${formatDate(report.day)}`}
    />
  ));

/** One person's report of one day, as they wrote it. */
export function ReportRow({ report, title }: { report: DailyReport; title: string }) {
  return (
    <li className={styles.report}>
      <h3>{title}</h3>
      <div>
        {report.did ? <Said name="Did" text={report.did} /> : null}
        {report.next ? <Said name="Next" text={report.next} /> : null}
        {report.blocked ? <Said name={report.sorted ? "Sorted" : "Stuck"} text={report.blocked} /> : null}
      </div>
    </li>
  );
}

const Said = ({ name, text }: { name: string; text: string }) => (
  <p className={styles.said}>
    <b>{name}</b>
    <span>{text}</span>
  </p>
);
