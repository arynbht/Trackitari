import type { Metadata } from "next";
import { asUser } from "@/db/client";
import { localDate } from "@/domain/time";
import { listClients } from "@/server/clients";
import { now } from "@/server/clock";
import { requireMember } from "@/server/member";
import { listRepeating, monthlyHeadline } from "@/server/repeating";
import { PageTop } from "@/ui/page-top";
import { MoneyLinks } from "../money-links";
import { RepeatingList } from "./repeating-list";

export const metadata: Metadata = { title: "Repeating" };

export default async function RepeatingPage() {
  const member = await requireMember();
  if (!member.canManage) {
    return <PageTop here="/money" title="Only owners and managers can see invoices." />;
  }
  const { rows, clients } = await asUser(member.userId, async (tx) => ({
    rows: await listRepeating(tx, member),
    clients: await listClients(tx, member),
  }));
  return (
    <main>
      <PageTop
        here="/money"
        title={monthlyHeadline(rows, member.currency)}
        action={<MoneyLinks here="/money/repeating" />}
      />
      <RepeatingList
        rows={rows}
        clients={clients.map(({ id, name, archived }) => ({ id, name, archived }))}
        currency={member.currency}
        today={localDate(now(), member.timezone)}
      />
    </main>
  );
}
