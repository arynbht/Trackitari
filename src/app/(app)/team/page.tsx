import type { Metadata } from "next";
import { asUser } from "@/db/client";
import { formatDate, formatMinutes, localDate, weekStart } from "@/domain/time";
import { weekFrom } from "@/domain/week";
import { now } from "@/server/clock";
import { requireMember, type Member } from "@/server/member";
import { pendingInvites, weekOf, type Teammate } from "@/server/team";
import { PageTop } from "@/ui/page-top";
import { WeekLinks } from "@/ui/week-links";
import { TeamList } from "./team-list";

export const metadata: Metadata = { title: "Team" };

export default async function TeamPage({ searchParams }: PageProps<"/team">) {
  const member = await requireMember();
  const today = localDate(now(), member.timezone);
  const monday = weekFrom((await searchParams).week, today);
  const when = monday === weekStart(today) ? "this week" : `in the week of ${formatDate(monday)}`;
  const { people, invites } = await asUser(member.userId, async (tx) => ({
    people: await weekOf(tx, member, monday),
    invites: member.role === "owner" ? await pendingInvites(tx, member) : [],
  }));

  return (
    <main>
      <PageTop
        here="/team"
        title={headline(people, member, when)}
        action={<WeekLinks path="/team" monday={monday} today={today} />}
      />
      <TeamList
        key={monday}
        people={people}
        invites={invites}
        me={member.userId}
        myRole={member.role}
        monday={monday}
      />
    </main>
  );
}

function headline(people: Teammate[], { canManage, userId }: Member, when: string): string {
  if (!canManage) {
    const mine = people.find((person) => person.userId === userId)?.minutes ?? 0;
    return `You have ${formatMinutes(mine)} ${when}.`;
  }
  const waiting = people.reduce((sum, person) => sum + person.waitingMinutes, 0);
  if (waiting) return `${formatMinutes(waiting)} ${when} is waiting for approval.`;
  const size = people.filter((person) => person.role).length;
  return size === 1 ? "You are the only one on the team." : `${size} people are on the team.`;
}
