import type { Metadata } from "next";
import { asUser } from "@/db/client";
import { localDate } from "@/domain/time";
import { listEstimates } from "@/server/estimates";
import { requireMember } from "@/server/member";
import { PageTop } from "@/ui/page-top";
import { EstimateList, EstimatesTop } from "./estimate-list";

export const metadata: Metadata = { title: "Estimates" };

export default async function EstimatesPage() {
  const member = await requireMember();
  if (!member.canManage) {
    return <PageTop here="/money" title="Only owners and managers can see invoices." />;
  }
  const listed = await asUser(member.userId, (tx) => listEstimates(tx, member));
  const estimates = listed.map(({ sentAt, ...estimate }) => ({
    ...estimate,
    sentOn: sentAt && localDate(sentAt, member.timezone),
  }));

  return (
    <main>
      <EstimatesTop estimates={estimates} currency={member.currency} />
      <EstimateList estimates={estimates} currency={member.currency} />
    </main>
  );
}
