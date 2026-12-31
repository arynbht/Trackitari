import type { Metadata } from "next";
import { asUser } from "@/db/client";
import { localDate } from "@/domain/time";
import { now } from "@/server/clock";
import { listExpenses, mileRateOf } from "@/server/expenses";
import { requireMember } from "@/server/member";
import { waitingReceipts } from "@/server/receipts";
import { openProjects } from "@/server/time";
import { PageTop } from "@/ui/page-top";
import { MoneyLinks } from "../money-links";
import { ExpenseList, headline } from "./expense-list";

export const metadata: Metadata = { title: "Expenses" };

export default async function ExpensesPage() {
  const member = await requireMember();
  if (!member.canManage) {
    return <PageTop here="/money" title="Only owners and managers can see invoices." />;
  }
  const { expenses, projects, mileRate, waiting } = await asUser(member.userId, async (tx) => ({
    expenses: await listExpenses(tx, member),
    projects: await openProjects(tx, member),
    mileRate: await mileRateOf(tx, member),
    waiting: await waitingReceipts(tx, member),
  }));

  return (
    <main>
      <PageTop
        here="/money"
        title={headline(expenses, member.currency)}
        action={<MoneyLinks here="/money/expenses" />}
      />
      <ExpenseList
        expenses={expenses}
        projects={projects}
        currency={member.currency}
        today={localDate(now(), member.timezone)}
        mileRate={mileRate}
        waiting={waiting}
      />
    </main>
  );
}
