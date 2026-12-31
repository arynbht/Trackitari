import type { Metadata, Route } from "next";
import Link from "next/link";
import { asUser } from "@/db/client";
import { earningBins } from "@/domain/bins";
import { monthFrom } from "@/domain/month-start";
import { hasRows } from "@/domain/sheet";
import { localDate } from "@/domain/time";
import { now } from "@/server/clock";
import { requireMember } from "@/server/member";
import { monthsReport, twelveMonths } from "@/server/reports/months";
import { EarnedPicture } from "../earned-picture";
import { ReportFoot } from "../foot";
import { ManagersOnly, ReportFrame } from "../frame";
import frame from "../frame.module.css";
import { SheetTable } from "../sheet-table";

export const metadata: Metadata = { title: "Twelve months" };

const HERE = "/reports/months";

export default async function MonthsPage({ searchParams }: PageProps<"/reports/months">) {
  const member = await requireMember();
  if (!member.canManage) return <ManagersOnly here={HERE} />;
  const today = localDate(now(), member.timezone);
  const months = twelveMonths(await searchParams, today);
  const { title, attention, sheet, billed } = await asUser(member.userId, (tx) => monthsReport(tx, member, months));
  const end = months.to.slice(0, 7);
  const to = (count: number) => `${HERE}?end=${monthFrom(months.to, count).slice(0, 7)}` as Route;

  return (
    <ReportFrame
      here={HERE}
      canManage
      title={title}
      attention={attention}
      picture={
        billed.length ? (
          <EarnedPicture
            bins={earningBins(billed, months.from, months.to)}
            size="month"
            currency={member.currency}
            label="Billed each month"
          />
        ) : null
      }
    >
      <nav aria-label="Years" className={frame.files}>
        <Link href={to(-12)}>The twelve months before</Link>
        {end < today.slice(0, 7) ? <Link href={to(12)}>The twelve months after</Link> : null}
      </nav>
      {hasRows(sheet) ? <SheetTable sheet={sheet} /> : null}
      <ReportFoot about={sheet.about} query={`report=months&end=${end}`} />
    </ReportFrame>
  );
}
