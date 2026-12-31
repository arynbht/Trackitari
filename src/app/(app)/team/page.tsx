import type { Metadata } from "next";
import { asUser } from "@/db/client";
import { formatMinutes, localDate, weekStart } from "@/domain/time";
import { now } from "@/server/clock";
import { requireMember, type Member } from "@/server/member";
import { pendingInvites, weekOf, type Teammate } from "@/server/team";
import { PageTop } from "@/ui/page-top";
import { TeamList } from "./team-list";

export const metadata: Metadata = { title: "Team" };

export default async function TeamPage() {
  const member = await requireMember();
  const monday = weekStart(localDate(now(), member.timezone));
  const { people, invites } = await asUser(member.userId, async (tx) => ({
    people: await weekOf(tx, member, monday),
    invites: member.role === "owner" ? await pendingInvites(tx, member) : [],
  }));

  return (
    <main>
      <PageTop here="/team" title={headline(people, member)} />
      <TeamList people={people} invites={invites} me={member.userId} myRole={member.role} monday={monday} />
    </main>
  );
}

function headline(people: Teammate[], { canManage, userId }: Member): string {
  if (!canManage) {
    const mine = people.find((person) => person.userId === userId)?.minutes ?? 0;
    return `You have ${formatMinutes(mine)} this week.`;
  }
  const waiting = people.reduce((sum, person) => sum + person.waitingMinutes, 0);
  if (waiting) return `${formatMinutes(waiting)} this week is waiting for approval.`;
  return people.length === 1 ? "You are the only one on the team." : `${people.length} people are on the team.`;
}
