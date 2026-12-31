import type { Metadata } from "next";
import { asUser } from "@/db/client";
import { binSize, earningBins } from "@/domain/bins";
import { localDate } from "@/domain/time";
import { now } from "@/server/clock";
import { requireMember } from "@/server/member";
import { earnedByDay, report, reportAsked } from "@/server/reports";
import { EarnedPicture } from "./earned-picture";
import { ReportFrame } from "./frame";
import { headline, ReportTable } from "./report-table";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const member = await requireMember();
  const asked = reportAsked(await searchParams, localDate(now(), member.timezone));
  const days = { from: asked.from, to: asked.to };
  const { rows, earned } = await asUser(member.userId, async (tx) => ({
    rows: await report(tx, member, asked),
    earned: await earnedByDay(tx, member, asked),
  }));

  return (
    <ReportFrame
      here="/reports"
      canManage={member.canManage}
      title={headline(rows, asked.period, member.currency, member.canManage, days)}
      picture={
        earned.some((row) => row.cents > 0) ? (
          <EarnedPicture
            bins={earningBins(earned, asked.from, asked.to)}
            size={binSize(asked.from, asked.to)}
            currency={member.currency}
          />
        ) : null
      }
    >
      <ReportTable
        rows={rows}
        period={asked.period}
        days={days}
        by={asked.by}
        currency={member.currency}
        canManage={member.canManage}
      />
    </ReportFrame>
  );
}
