import type { Tx } from "@/data/db";
import type { Me } from "@/data/me";
import { owedReport } from "@/data/reports/owed";
import { hasRows } from "@/domain/sheet";
import { localDate } from "@/domain/time";
import { useLoad } from "@/ui/app";
import { Empty } from "@/ui/notice";
import { Unread } from "@/ui/unread";
import { DuePicture } from "../money/due-picture";
import { owedIn } from "../money/money-actions";
import { headline } from "../money/money-words";
import { ReportFoot } from "./report-foot";
import { ReportFrame } from "./report-frame";
import { SheetTable } from "./sheet-table";

async function load(tx: Tx, me: Me, now: Date) {
  const today = localDate(now, me.timezone);
  return { today, ...(await owedReport(tx, me, today)) };
}

/** What is owed and how late it is, and how long each client takes to pay. */
export function OwedScreen() {
  const { data, problem } = useLoad(load);
  if (!data) return <Unread here="/reports" problem={problem} />;
  const { today, unpaid, owed, toGiveBack, speed } = data;
  return (
    <ReportFrame
      here="/reports/owed"
      {...headline(owedIn(unpaid))}
      problem={problem}
      picture={unpaid.length ? <DuePicture unpaid={unpaid} today={today} /> : null}
    >
      {hasRows(owed) ? (
        <>
          <SheetTable sheet={owed} />
          <ReportFoot sheet={owed} of="what is owed" />
        </>
      ) : (
        <Empty>An invoice stands here from the day it has its number until all of it is paid.</Empty>
      )}
      {hasRows(toGiveBack) ? (
        <>
          <h2>{toGiveBack.title}</h2>
          <SheetTable sheet={toGiveBack} />
          <ReportFoot sheet={toGiveBack} of="what to give back" />
        </>
      ) : null}
      <h2>{speed.title}</h2>
      {hasRows(speed) ? (
        <>
          <SheetTable sheet={speed} />
          <ReportFoot sheet={speed} of="how long clients take" />
        </>
      ) : (
        <p>Mark an invoice paid, and how long it took is counted here.</p>
      )}
    </ReportFrame>
  );
}
