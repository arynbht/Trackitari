import type { Metadata } from "next";
import { asUser } from "@/db/client";
import { hasRows } from "@/domain/sheet";
import { spanQuery } from "@/domain/span";
import { localDate } from "@/domain/time";
import { now } from "@/server/clock";
import { requireMember } from "@/server/member";
import { clientAsked, clientReport, clientsToReport } from "@/server/reports/client-work";
import { Empty } from "@/ui/notice";
import { ReportFoot } from "../foot";
import { ManagersOnly, ReportFrame } from "../frame";
import { SheetTable } from "../sheet-table";
import { Skyline } from "../skyline";
import { When } from "../when";
import { ClientChoice } from "./client-choice";

export const metadata: Metadata = { title: "Report for a client" };

const HERE = "/reports/client";
const ON_THE_PAGE =
  "The files have these figures and nothing else: no names of your people, no notes about the client and no pay. Hours are the ones you charge for, so they match the invoices. A fixed price counts on the day it is invoiced.";

export default async function ClientReportPage({ searchParams }: PageProps<"/reports/client">) {
  const member = await requireMember();
  if (!member.canManage) return <ManagersOnly here={HERE} />;
  const params = await searchParams;
  const found = await asUser(member.userId, async (tx) => {
    const clients = await clientsToReport(tx, member);
    const { client, money, span } = clientAsked(params, clients, localDate(now(), member.timezone));
    return client && { clients, client, money, span, report: await clientReport(tx, member, { client, money, span }) };
  });
  if (!found) {
    return (
      <ReportFrame here={HERE} canManage title="There is no client to report on yet.">
        <Empty>Add a client and log some time for them first.</Empty>
      </ReportFrame>
    );
  }

  const { clients, client, money, span, report } = found;
  const keep = { client: client.id, ...(money ? { money: "yes" } : {}) };
  return (
    <ReportFrame
      here={HERE}
      canManage
      title={report.title}
      attention={report.attention}
      picture={
        <Skyline slots={report.slots} currency={member.currency} label={`Hours for ${client.name}, by project`} />
      }
    >
      <ClientChoice clients={clients} client={client.id} money={money} when={spanQuery(span)} />
      <When path={HERE} span={span} keep={keep} />
      {hasRows(report.sheet) ? (
        <>
          <SheetTable sheet={report.sheet} />
          <ReportFoot about={[ON_THE_PAGE]} query={`report=client&${new URLSearchParams(keep)}&${spanQuery(span)}`} />
        </>
      ) : null}
    </ReportFrame>
  );
}
