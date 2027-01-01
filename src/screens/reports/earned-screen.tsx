import { useCallback } from "react";
import type { Tx } from "@/data/db";
import type { Me } from "@/data/me";
import { earnedReport } from "@/data/reports/earned";
import { earnedAsked, GROUPINGS, type Grouping } from "@/data/reports/grouping";
import { hasRows } from "@/domain/sheet";
import { spanQuery } from "@/domain/span";
import { localDate } from "@/domain/time";
import { useLoad } from "@/ui/app";
import { Link } from "@/ui/link";
import { Empty } from "@/ui/notice";
import { Unread } from "@/ui/unread";
import { EarnedPicture } from "./earned-picture";
import { EarnedRows } from "./earned-rows";
import s from "./earned.module.css";
import { ReportFoot } from "./report-foot";
import { ReportFrame } from "./report-frame";
import r from "./reports.module.css";
import { SheetTable } from "./sheet-table";
import { When } from "./when";

const LABELS: Record<Grouping, string> = { client: "By client", project: "By project", month: "By month" };

async function load(tx: Tx, me: Me, now: Date, params: URLSearchParams) {
  const asked = earnedAsked(Object.fromEntries(params), localDate(now, me.timezone));
  return { currency: me.currency, ...(await earnedReport(tx, me, asked)) };
}

/** What was earned, billed and paid in a chosen time. */
export function EarnedScreen({ params }: { params: URLSearchParams }) {
  const { data, problem } = useLoad(useCallback((tx: Tx, me: Me, now: Date) => load(tx, me, now, params), [params]));
  if (!data) return <Unread here="/reports" problem={problem} />;
  const { asked, title, currency, rows, earned, sheet, fixed, left } = data;
  return (
    <ReportFrame
      here="/reports"
      title={title}
      problem={problem}
      picture={<EarnedPicture rows={earned} days={asked} currency={currency} label="Earned over this time" />}
    >
      <div className={s.choose}>
        <When path="/reports" span={asked} keep={{ by: asked.by }} />
        <nav aria-label="Grouping">
          {GROUPINGS.map((by) => (
            <Link key={by} href={`/reports?${spanQuery(asked)}&by=${by}`} aria-current={by === asked.by || undefined}>
              {LABELS[by]}
            </Link>
          ))}
        </nav>
      </div>
      {rows.length ? (
        <>
          <EarnedRows rows={rows} currency={currency} />
          <ReportFoot key={sheet.file} sheet={sheet} />
        </>
      ) : (
        <Empty
          action={
            <Link className={r.next} href="/today">
              Log time
            </Link>
          }
        >
          Finished time shows up here, and so do invoices, payments and expenses.
        </Empty>
      )}
      {left ? (
        <>
          <h2>Left after expenses</h2>
          <p>{left.says}</p>
          <SheetTable sheet={left.sheet} />
          <ReportFoot key={left.sheet.file} sheet={left.sheet} of="what is left" />
        </>
      ) : null}
      {hasRows(fixed) ? (
        <>
          <h2>{fixed.title}</h2>
          <SheetTable sheet={fixed} />
          <ReportFoot key={fixed.file} sheet={fixed} of="fixed prices" />
        </>
      ) : null}
    </ReportFrame>
  );
}
