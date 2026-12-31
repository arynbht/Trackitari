import "server-only";
import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { billedTime, clients, profiles, projects, timeEntries } from "@/db/schema";
import { weekStart } from "@/domain/time";
import { Refusal } from "./action";
import { budgetsUsed, monthStart, type UsedBudget } from "./budgets";
import { draftInvoice } from "./invoices";
import type { Member } from "./member";
import { isApproved, unbilledByClient } from "./unbilled";

/** One person's hours for a client that nobody has approved. `week` is the Monday of the oldest. */
export type Waiting = { userId: string; name: string; minutes: number; week: string };

export type OverBudget = Pick<UsedBudget, "projectId" | "projectName" | "used" | "budget">;

export type CloseClient = {
  clientId: string;
  clientName: string;
  color: string;
  readyCents: number;
  /** Something can go on a draft now, even if it comes to nothing. */
  canDraft: boolean;
  noRateMinutes: number;
  waiting: Waiting[];
  overBudget: OverBudget[];
};

/** Every client with something finished and not on an invoice, the most ready to bill first. */
export async function closeList(tx: Db, member: Member): Promise<CloseClient[]> {
  const ready = await unbilledByClient(tx, member.workspaceId);
  const time = await unbilledTime(tx, member.workspaceId);
  const { workspaceId, currency } = member;
  const budgets = await budgetsUsed(tx, { workspaceId, currency, monthFrom: monthStart(member) });
  const over = budgets.filter(({ percent }) => percent > 100);
  const readyFor = new Map(ready.map((row) => [row.clientId, row.cents]));
  const listed = new Map([...ready, ...time].map((row) => [row.clientId, row]));

  const rows = [...listed.values()].map(({ clientId, clientName, color }) => {
    const theirs = time.filter((row) => row.clientId === clientId);
    return {
      clientId,
      clientName,
      color,
      readyCents: readyFor.get(clientId) ?? 0,
      canDraft: readyFor.has(clientId),
      noRateMinutes: theirs.reduce((sum, row) => sum + row.noRateMinutes, 0),
      waiting: waitingIn(theirs),
      overBudget: over
        .filter((project) => project.clientId === clientId)
        .map(({ projectId, projectName, used, budget }) => ({ projectId, projectName, used, budget })),
    };
  });
  return rows.sort((a, b) => b.readyCents - a.readyCents || a.clientName.localeCompare(b.clientName));
}

/** Billable time on no live invoice, approved or not, by client and person. */
async function unbilledTime(tx: Db, workspaceId: string) {
  const minutesWhere = (condition: ReturnType<typeof sql>) =>
    sql<number>`coalesce(sum(${timeEntries.minutes}) filter (where ${condition}), 0)`.mapWith(Number);
  const waiting = sql`not ${isApproved}`;
  return tx
    .select({
      clientId: clients.id,
      clientName: clients.name,
      color: clients.color,
      userId: timeEntries.userId,
      name: profiles.name,
      email: profiles.email,
      noRateMinutes: minutesWhere(sql`${timeEntries.rateCents} = 0`),
      waitingMinutes: minutesWhere(waiting),
      waitingSince: sql<string | null>`min(${timeEntries.workDate}) filter (where ${waiting})`,
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(profiles, eq(profiles.id, timeEntries.userId))
    .leftJoin(billedTime, and(eq(billedTime.timeEntryId, timeEntries.id), isNull(billedTime.releasedAt)))
    .where(
      and(
        eq(timeEntries.workspaceId, workspaceId),
        eq(timeEntries.billable, true),
        isNotNull(timeEntries.minutes),
        isNull(projects.fixedCents),
        isNull(billedTime.id),
      ),
    )
    .groupBy(clients.id, timeEntries.userId, profiles.id)
    .orderBy(asc(profiles.name), asc(timeEntries.userId));
}

function waitingIn(rows: Awaited<ReturnType<typeof unbilledTime>>): Waiting[] {
  return rows.flatMap(({ userId, name, email, waitingMinutes, waitingSince }) =>
    waitingSince ? [{ userId, name: name || email || "", minutes: waitingMinutes, week: weekStart(waitingSince) }] : [],
  );
}

/** Drafts an invoice for each client. It runs in the caller's transaction, so one refusal undoes them all. */
export async function draftAll(tx: Db, member: Member, clientIds: string[], now: Date): Promise<number> {
  if (!member.canManage) throw new Refusal("Only an owner or a manager can draft invoices.");
  const drafts = new Set<string>();
  // The same order every time, so two people drafting at once can't each hold a client the other wants.
  for (const clientId of [...clientIds].sort()) {
    drafts.add(await draftInvoice(tx, member, clientId, now));
  }
  return drafts.size;
}
