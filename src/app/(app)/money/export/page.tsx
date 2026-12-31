import type { Metadata } from "next";
import { periodFrom } from "@/domain/period";
import { localDate } from "@/domain/time";
import { now } from "@/server/clock";
import { requireMember } from "@/server/member";
import { PageTop } from "@/ui/page-top";
import { MoneyLinks } from "../money-links";
import { ExportForm } from "./export-form";

export const metadata: Metadata = { title: "Export for accounting" };

export default async function ExportPage() {
  const member = await requireMember();
  if (!member.canManage) {
    return <PageTop here="/money" title="Only owners and managers can see invoices." />;
  }
  const today = localDate(now(), member.timezone);
  const year = Number(today.slice(0, 4));
  const periods = [
    { name: "Last month", ...periodFrom("last-month", today) },
    { name: "This month", ...periodFrom("this-month", today) },
    { name: "This quarter", ...periodFrom("this-quarter", today) },
    { name: `All of ${year}`, ...periodFrom("this-year", today) },
    { name: `All of ${year - 1}`, ...periodFrom("this-year", `${year - 1}-01-01`) },
  ];
  return (
    <main>
      <PageTop here="/money" title="Export for accounting." action={<MoneyLinks here="/money" />} />
      <ExportForm periods={periods} />
    </main>
  );
}
