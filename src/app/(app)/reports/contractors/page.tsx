import type { Metadata } from "next";
import Link from "next/link";
import { asUser } from "@/db/client";
import { hasRows } from "@/domain/sheet";
import { spanFrom, spanQuery } from "@/domain/span";
import { localDate } from "@/domain/time";
import { now } from "@/server/clock";
import { requireMember } from "@/server/member";
import { contractorsReport } from "@/server/reports/contractors";
import { Empty } from "@/ui/notice";
import { ReportFoot } from "../foot";
import { ManagersOnly, ReportFrame } from "../frame";
import { SheetTable } from "../sheet-table";
import { Skyline } from "../skyline";
import { When } from "../when";

export const metadata: Metadata = { title: "Owed to contractors" };

const HERE = "/reports/contractors";

export default async function ContractorsPage({ searchParams }: PageProps<"/reports/contractors">) {
  const member = await requireMember();
  if (!member.canManage) return <ManagersOnly here={HERE} />;
  const span = spanFrom(await searchParams, localDate(now(), member.timezone));
  const { title, attention, sheet, slots } = await asUser(member.userId, (tx) => contractorsReport(tx, member, span));

  return (
    <ReportFrame
      here={HERE}
      canManage
      title={title}
      attention={attention}
      picture={<Skyline slots={slots} currency={member.currency} label="Each contractor's hours, by project" />}
    >
      <When path={HERE} span={span} />
      {hasRows(sheet) ? (
        <>
          <SheetTable sheet={sheet} />
          <ReportFoot about={sheet.about} query={`report=contractors&${spanQuery(span)}`} />
        </>
      ) : (
        <Empty action={<Link href="/team">Open the team page</Link>}>
          Say who is a contractor, and what they are paid, on the team page.
        </Empty>
      )}
    </ReportFrame>
  );
}
