import type { Metadata } from "next";
import { asUser } from "@/db/client";
import { hasRows } from "@/domain/sheet";
import { localDate } from "@/domain/time";
import { now } from "@/server/clock";
import { requireMember } from "@/server/member";
import { capacityReport } from "@/server/reports/capacity";
import { ReportFoot } from "../foot";
import { ManagersOnly, ReportFrame } from "../frame";
import { SheetTable } from "../sheet-table";
import { CapacityPicture } from "./capacity-picture";
import styles from "./capacity.module.css";

export const metadata: Metadata = { title: "Capacity" };

const HERE = "/reports/capacity";

export default async function CapacityPage() {
  const member = await requireMember();
  if (!member.canManage) return <ManagersOnly here={HERE} />;
  const today = localDate(now(), member.timezone);
  const { title, attention, plans, sheet, tasks } = await asUser(member.userId, (tx) =>
    capacityReport(tx, member, today),
  );

  return (
    <ReportFrame here={HERE} canManage title={title} attention={attention} picture={<CapacityPicture plans={plans} />}>
      <SheetTable sheet={sheet} />
      <ReportFoot about={sheet.about} query="report=capacity" />
      {hasRows(tasks) ? (
        <div className={styles.tasks}>
          <h2>{tasks.title}</h2>
          <SheetTable sheet={tasks} />
        </div>
      ) : null}
    </ReportFrame>
  );
}
