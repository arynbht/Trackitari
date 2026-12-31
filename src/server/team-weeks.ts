import "server-only";
import { and, eq, isNotNull, isNull, lt, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { billedTime, memberships, profiles, timeEntries } from "@/db/schema";
import type { Sheet } from "@/domain/sheet";
import { addDays, formatDate } from "@/domain/time";
import type { Member } from "./member";
import { personName } from "./reports/earnings";

export type PersonWeek = {
  userId: string;
  name: string;
  monday: string;
  minutes: number;
  /** Hours nobody has approved. An owner's or a manager's own hours don't wait for anyone. */
  waitingMinutes: number;
  /** Hours that can still be taken back, because they are on no invoice. */
  canReopen: boolean;
  /** Where the hours stand, in a few words. */
  standing: string;
};

export const WEEKS_SHOWN = 8;

/**
 * The weeks before `monday`, the latest first: the last few, and every older one with hours still
 * waiting. A member gets their own.
 */
export async function earlierWeeks(tx: Db, member: Member, monday: string, count = WEEKS_SHOWN): Promise<PersonWeek[]> {
  const week = sql<string>`(${timeEntries.workDate} - (extract(isodow from ${timeEntries.workDate})::int - 1))::text`;
  const needsApproval = sql<boolean>`coalesce(${memberships.role} = 'member', true)`;
  const isOpen = sql`${billedTime.id} is null`;
  const minutes = (when = sql`true`) =>
    sql<number>`coalesce(sum(${timeEntries.minutes}) filter (where ${when}), 0)`.mapWith(Number);
  const rows = await tx
    .select({
      userId: timeEntries.userId,
      name: personName,
      monday: week,
      minutes: minutes(),
      waitingMinutes: minutes(sql`${timeEntries.approvedAt} is null and ${isOpen} and ${needsApproval}`),
      reopenable: minutes(sql`${timeEntries.approvedAt} is not null and ${isOpen}`),
      needsApproval,
    })
    .from(timeEntries)
    .innerJoin(profiles, eq(profiles.id, timeEntries.userId))
    .leftJoin(
      memberships,
      and(eq(memberships.userId, timeEntries.userId), eq(memberships.workspaceId, timeEntries.workspaceId)),
    )
    .leftJoin(billedTime, and(eq(billedTime.timeEntryId, timeEntries.id), isNull(billedTime.releasedAt)))
    .where(
      and(
        eq(timeEntries.workspaceId, member.workspaceId),
        member.canManage ? undefined : eq(timeEntries.userId, member.userId),
        isNotNull(timeEntries.minutes),
        lt(timeEntries.workDate, monday),
      ),
    )
    .groupBy(week, timeEntries.userId, profiles.id, memberships.role)
    .orderBy(sql`${week} desc`, personName);
  const since = addDays(monday, -7 * count);
  return rows
    .filter((row) => row.monday >= since || row.waitingMinutes > 0)
    .map(({ reopenable, needsApproval, ...row }) => ({
      ...row,
      canReopen: member.canManage && reopenable > 0,
      standing: standing(row.waitingMinutes, needsApproval),
    }));
}

function standing(waitingMinutes: number, needsApproval: boolean): string {
  if (waitingMinutes) return "Waiting for approval";
  return needsApproval ? "Approved" : "Needs no approval";
}

/** The same weeks, for a file. */
export function weeksSheet(weeks: PersonWeek[], member: Member, monday: string): Sheet {
  return {
    title: `Hours by week, before ${formatDate(monday, "full")}`,
    about: [`The last ${WEEKS_SHOWN} weeks, and any older one with hours still waiting for approval.`],
    days: [monday],
    currency: member.currency,
    groups: ["Week of"],
    columns: [
      { name: "Person", kind: "text" },
      { name: "Hours", kind: "hours" },
      { name: "Waiting", kind: "hours" },
      { name: "Where it stands", kind: "text" },
    ],
    sections: [...Map.groupBy(weeks, (week) => week.monday)].map(([day, people]) => ({
      group: [formatDate(day, "full")],
      rows: people.map((person) => ({
        key: `${person.userId} ${person.monday}`,
        cells: [person.name, person.minutes, person.waitingMinutes, person.standing],
      })),
    })),
  };
}
