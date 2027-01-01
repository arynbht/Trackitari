import type { Tx } from "@/data/db";
import type { Me } from "@/data/me";
import { openWorkReport } from "@/data/reports/open-work";
import { hasRows } from "@/domain/sheet";
import { localDate } from "@/domain/time";
import { useLoad } from "@/ui/app";
import { Link } from "@/ui/link";
import { Empty } from "@/ui/notice";
import { Unread } from "@/ui/unread";
import { EarnedPicture } from "./earned-picture";
import { ReportFoot } from "./report-foot";
import { ReportFrame } from "./report-frame";
import s from "./reports.module.css";
import { SheetTable } from "./sheet-table";

async function load(tx: Tx, me: Me, now: Date) {
  const today = localDate(now, me.timezone);
  return { today, currency: me.currency, ...(await openWorkReport(tx, me, today)) };
}

/** Work that isn't billed, and how old it is. */
export function OpenWorkScreen() {
  const { data, problem } = useLoad(load);
  if (!data) return <Unread here="/reports" problem={problem} />;
  const { today, currency, title, attention, open, sheet } = data;
  const oldest = open.reduce((first, { date }) => (date < first ? date : first), today);
  return (
    <ReportFrame
      here="/reports/unbilled"
      title={title}
      attention={attention}
      problem={problem}
      picture={
        <EarnedPicture
          rows={open}
          days={{ from: oldest, to: today }}
          currency={currency}
          label="Not billed, by when it was worked"
        />
      }
    >
      {hasRows(sheet) ? (
        <>
          <Link className={s.next} href="/money">
            Draft an invoice
          </Link>
          <SheetTable sheet={sheet} />
          <ReportFoot sheet={sheet} />
        </>
      ) : (
        <Empty>Finished work you charge for stands here until its invoice has a number.</Empty>
      )}
    </ReportFrame>
  );
}
