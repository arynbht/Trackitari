import type { Metadata } from "next";
import { asUser } from "@/db/client";
import { hasRows } from "@/domain/sheet";
import { spanFrom, spanQuery } from "@/domain/span";
import { localDate } from "@/domain/time";
import { now } from "@/server/clock";
import { requireMember } from "@/server/member";
import { peopleReport } from "@/server/reports/people";
import { ReportFoot } from "../foot";
import { ReportFrame } from "../frame";
import { SheetTable } from "../sheet-table";
import { Skyline } from "../skyline";
import { When } from "../when";

export const metadata: Metadata = { title: "Hours by person" };

const HERE = "/reports/people";

export default async function PeoplePage({ searchParams }: PageProps<"/reports/people">) {
  const member = await requireMember();
  const span = spanFrom(await searchParams, localDate(now(), member.timezone));
  const { title, sheet, slots } = await asUser(member.userId, (tx) => peopleReport(tx, member, span));

  return (
    <ReportFrame
      here={HERE}
      canManage={member.canManage}
      title={title}
      picture={<Skyline slots={slots} currency={member.currency} label="Each person's hours, by client" />}
    >
      <When path={HERE} span={span} />
      {hasRows(sheet) ? (
        <>
          <SheetTable sheet={sheet} />
          <ReportFoot about={sheet.about} query={`report=people&${spanQuery(span)}`} />
        </>
      ) : null}
    </ReportFrame>
  );
}
