import type { Metadata } from "next";
import { asUser } from "@/db/client";
import { binSize, earningBins } from "@/domain/bins";
import { hasRows } from "@/domain/sheet";
import { localDate } from "@/domain/time";
import { now } from "@/server/clock";
import { requireMember } from "@/server/member";
import { agedReport } from "@/server/reports/aged";
import { EarnedPicture } from "../earned-picture";
import { ReportFoot } from "../foot";
import { ManagersOnly, ReportFrame } from "../frame";
import { SheetTable } from "../sheet-table";

export const metadata: Metadata = { title: "Not billed yet" };

const HERE = "/reports/unbilled";

export default async function UnbilledPage() {
  const member = await requireMember();
  if (!member.canManage) return <ManagersOnly here={HERE} />;
  const today = localDate(now(), member.timezone);
  const { title, attention, sheet, open } = await asUser(member.userId, (tx) => agedReport(tx, member, today));
  const oldest = open.map((row) => row.date).sort()[0];

  return (
    <ReportFrame
      here={HERE}
      canManage
      title={title}
      attention={attention}
      picture={
        oldest ? (
          <EarnedPicture
            bins={earningBins(open, oldest, today)}
            size={binSize(oldest, today)}
            currency={member.currency}
            label="Not billed, by when it was worked"
          />
        ) : null
      }
    >
      {hasRows(sheet) ? (
        <>
          <SheetTable sheet={sheet} />
          <ReportFoot about={sheet.about} query="report=unbilled" />
        </>
      ) : null}
    </ReportFrame>
  );
}
