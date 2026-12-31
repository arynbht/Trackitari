import type { Metadata } from "next";
import { asUser } from "@/db/client";
import { closeList } from "@/server/close";
import { requireMember } from "@/server/member";
import { PageTop } from "@/ui/page-top";
import { CloseList } from "./close-list";

export const metadata: Metadata = { title: "Bill everyone" };

export default async function ClosePage() {
  const member = await requireMember();
  if (!member.canManage) {
    return <PageTop here="/money" title="Only owners and managers can see invoices." />;
  }
  const rows = await asUser(member.userId, (tx) => closeList(tx, member));
  return (
    <main>
      <CloseList rows={rows} currency={member.currency} />
    </main>
  );
}
