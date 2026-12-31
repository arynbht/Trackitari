import type { Metadata } from "next";
import { asUser } from "@/db/client";
import { choresHeadline, listAutomations } from "@/server/automation-record";
import { now } from "@/server/clock";
import { requireMember } from "@/server/member";
import { PageTop } from "@/ui/page-top";
import { AutomationList } from "./automation-list";

export const metadata: Metadata = { title: "Automations" };

export default async function AutomationsPage() {
  const member = await requireMember();
  if (!member.canManage) {
    return <PageTop here="/automations" title="Only owners and managers can set up automations." />;
  }
  const { rules, doneThisMonth } = await asUser(member.userId, (tx) => listAutomations(tx, member, now()));
  return (
    <main>
      <PageTop
        here="/automations"
        title={choresHeadline(
          rules.filter((rule) => !rule.removed),
          doneThisMonth,
        )}
      />
      <AutomationList rules={rules} currency={member.currency} />
    </main>
  );
}
