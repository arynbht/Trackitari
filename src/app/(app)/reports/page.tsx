import type { Metadata } from "next";
import { asUser } from "@/db/client";
import { localDate } from "@/domain/time";
import { now } from "@/server/clock";
import { requireMember } from "@/server/member";
import { report, reportAsked } from "@/server/reports";
import { PageTop } from "@/ui/page-top";
import { headline, ReportTable } from "./report-table";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const member = await requireMember();
  const asked = reportAsked(await searchParams, localDate(now(), member.timezone));
  const rows = await asUser(member.userId, (tx) => report(tx, member, asked));

  return (
    <main>
      <PageTop here="/reports" title={headline(rows, asked.period, member.currency)} />
      <ReportTable
        rows={rows}
        period={asked.period}
        by={asked.by}
        currency={member.currency}
        canManage={member.canManage}
      />
    </main>
  );
}
