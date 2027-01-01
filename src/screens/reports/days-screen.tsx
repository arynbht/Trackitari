import { useCallback } from "react";
import type { Tx } from "@/data/db";
import type { Me } from "@/data/me";
import { daysReport } from "@/data/reports/days-worked";
import { hasRows } from "@/domain/sheet";
import { localDate } from "@/domain/time";
import { yearFrom } from "@/domain/year-work";
import { useLoad } from "@/ui/app";
import { Link } from "@/ui/link";
import { Empty } from "@/ui/notice";
import { Unread } from "@/ui/unread";
import { ReportFoot } from "./report-foot";
import { ReportFrame } from "./report-frame";
import s from "./reports.module.css";
import { SheetTable } from "./sheet-table";
import { YearPicture } from "./year-picture";

async function load(tx: Tx, me: Me, now: Date, asked: string | null) {
  const today = localDate(now, me.timezone);
  const year = yearFrom(asked, today);
  return { year, thisYear: yearFrom(null, today), ...(await daysReport(tx, me, year)) };
}

/** The days of a year that were worked, and how long each week was. */
export function DaysScreen({ params }: { params: URLSearchParams }) {
  const asked = params.get("year");
  const { data, problem } = useLoad(useCallback((tx: Tx, me: Me, now: Date) => load(tx, me, now, asked), [asked]));
  if (!data) return <Unread here="/reports" problem={problem} />;
  const { year, thisYear, title, weeks, sheet } = data;
  return (
    <ReportFrame
      here="/reports/days"
      title={title}
      problem={problem}
      picture={<YearPicture weeks={weeks} label={`The weeks of ${year}`} />}
    >
      <nav aria-label="Years" className={s.years}>
        <Link href={`/reports/days?year=${year - 1}`}>{year - 1}</Link>
        {year < thisYear ? <Link href={`/reports/days?year=${year + 1}`}>{year + 1}</Link> : null}
      </nav>
      {hasRows(sheet) ? (
        <>
          <SheetTable sheet={sheet} />
          <ReportFoot key={sheet.file} sheet={sheet} />
        </>
      ) : (
        <Empty>Every day you log time on is marked here.</Empty>
      )}
    </ReportFrame>
  );
}
