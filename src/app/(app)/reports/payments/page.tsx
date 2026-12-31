import type { Metadata } from "next";
import { asUser } from "@/db/client";
import { binSize, earningBins } from "@/domain/bins";
import { hasRows } from "@/domain/sheet";
import { spanFrom, spanQuery } from "@/domain/span";
import { localDate } from "@/domain/time";
import { now } from "@/server/clock";
import { requireMember } from "@/server/member";
import { receivedReport } from "@/server/reports/received";
import { EarnedPicture } from "../earned-picture";
import { ReportFoot } from "../foot";
import { ManagersOnly, ReportFrame } from "../frame";
import { SheetTable } from "../sheet-table";
import { When } from "../when";

export const metadata: Metadata = { title: "Payments received" };

const HERE = "/reports/payments";

export default async function PaymentsPage({ searchParams }: PageProps<"/reports/payments">) {
  const member = await requireMember();
  if (!member.canManage) return <ManagersOnly here={HERE} />;
  const span = spanFrom(await searchParams, localDate(now(), member.timezone));
  const { title, sheet, received } = await asUser(member.userId, (tx) => receivedReport(tx, member, span));

  return (
    <ReportFrame
      here={HERE}
      canManage
      title={title}
      picture={
        received.length ? (
          <EarnedPicture
            bins={earningBins(received, span.from, span.to)}
            size={binSize(span.from, span.to)}
            currency={member.currency}
            label="Received"
          />
        ) : null
      }
    >
      <When path={HERE} span={span} />
      {hasRows(sheet) ? (
        <>
          <SheetTable sheet={sheet} />
          <ReportFoot about={sheet.about} query={`report=payments&${spanQuery(span)}`} />
        </>
      ) : null}
    </ReportFrame>
  );
}
