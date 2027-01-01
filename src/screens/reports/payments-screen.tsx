import { useCallback } from "react";
import type { Tx } from "@/data/db";
import type { Me } from "@/data/me";
import { receivedReport } from "@/data/reports/received";
import { hasRows } from "@/domain/sheet";
import { spanFrom } from "@/domain/span";
import { localDate } from "@/domain/time";
import { useLoad } from "@/ui/app";
import { Empty } from "@/ui/notice";
import { Unread } from "@/ui/unread";
import { EarnedPicture } from "./earned-picture";
import { ReportFoot } from "./report-foot";
import { ReportFrame } from "./report-frame";
import { SheetTable } from "./sheet-table";
import { When } from "./when";

async function load(tx: Tx, me: Me, now: Date, params: URLSearchParams) {
  const span = spanFrom(Object.fromEntries(params), localDate(now, me.timezone));
  return { span, currency: me.currency, ...(await receivedReport(tx, me, span)) };
}

/** The money that arrived in a chosen time. */
export function PaymentsScreen({ params }: { params: URLSearchParams }) {
  const { data, problem } = useLoad(useCallback((tx: Tx, me: Me, now: Date) => load(tx, me, now, params), [params]));
  if (!data) return <Unread here="/reports" problem={problem} />;
  const { span, currency, title, sheet, received } = data;
  return (
    <ReportFrame
      here="/reports/payments"
      title={title}
      problem={problem}
      picture={<EarnedPicture rows={received} days={span} currency={currency} label="Money that arrived" />}
    >
      <When path="/reports/payments" span={span} />
      {hasRows(sheet) ? (
        <>
          <SheetTable sheet={sheet} />
          <ReportFoot key={sheet.file} sheet={sheet} />
        </>
      ) : (
        <Empty>A payment shows up here once you mark its invoice paid.</Empty>
      )}
    </ReportFrame>
  );
}
