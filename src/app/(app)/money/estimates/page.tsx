import type { Metadata } from "next";
import { asUser } from "@/db/client";
import { localDate } from "@/domain/time";
import { listEstimates } from "@/server/estimates";
import { requireMember } from "@/server/member";
import { PageTop } from "@/ui/page-top";
import { MoneyLinks } from "../money-links";
import { EstimateList, headline, WaitingPicture } from "./estimate-list";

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
      <PageTop
        here="/money"
        title={headline(estimates, member.currency)}
        action={<MoneyLinks here="/money/estimates" />}
      >
        <WaitingPicture estimates={estimates} currency={member.currency} />
      </PageTop>
      <EstimateList estimates={estimates} currency={member.currency} />
    </main>
  );
}
