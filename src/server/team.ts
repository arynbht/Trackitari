import "server-only";
import { and, asc, eq, gt, isNotNull, isNull, lte, gte, notExists, notInArray, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { billedTime, invites, memberships, profiles, timeEntries } from "@/db/schema";
import { addDays, localDate } from "@/domain/time";
import { Refusal } from "./action";
import { now } from "./clock";
import type { Member } from "./member";
import { hashToken, newToken } from "./tokens";

export type Role = Member["role"];

export type Teammate = {
  userId: string;
  name: string;
  /** Null for someone who has left, listed while they have time in the week. */
  role: Role | null;
  /** Finished time this week. Null when the person asking may not see it. */
  minutes: number | null;
  /** Finished time that is neither approved nor on an invoice. */
  waitingMinutes: number;
  /** Some of the week is approved, and nothing is waiting. */
  approved: boolean;
  /** Some approved time is not on an invoice yet, so it can still be taken back. */
  canReopen: boolean;
};

export type PendingInvite = { id: string; email: string; role: Role; expiresOn: string };

const INVITE_LASTS = 7 * 24 * 60 * 60_000;
const OWNERS_CHANGE_PEOPLE = "Only an owner can change roles or remove people.";
const MANAGERS_APPROVE = "Only an owner or a manager can approve time.";

function refuseUnlessOwner(member: Member, words: string) {
  if (member.role !== "owner") throw new Refusal(words);
}

/** A new invite. The token returned is the only copy: the database keeps its hash. */
export async function invite(tx: Db, member: Member, email: string, role: Role): Promise<string> {
  refuseUnlessOwner(member, "Only an owner can invite people.");
  if (role === "owner") throw new Refusal("Nobody can be invited as an owner.");
  const address = email.trim().toLowerCase();
  await refuseTeammate(tx, member, address);
  await tx
    .delete(invites)
    .where(and(eq(invites.workspaceId, member.workspaceId), eq(invites.email, address), isNull(invites.acceptedAt)));
  const token = newToken();
  await tx.insert(invites).values({
    workspaceId: member.workspaceId,
    email: address,
    role,
    tokenHash: hashToken(token),
    invitedBy: member.userId,
    expiresAt: new Date(now().getTime() + INVITE_LASTS),
  });
  return token;
}

async function refuseTeammate(tx: Db, member: Member, address: string) {
  const [found] = await tx
    .select({ userId: memberships.userId })
    .from(memberships)
    .innerJoin(profiles, eq(profiles.id, memberships.userId))
    .where(and(eq(memberships.workspaceId, member.workspaceId), sql`lower(${profiles.email}) = ${address}`));
  if (found) throw new Refusal("They are already on the team.");
}

export async function cancelInvite(tx: Db, member: Member, inviteId: string): Promise<void> {
  refuseUnlessOwner(member, "Only an owner can cancel an invite.");
  const gone = await tx
    .delete(invites)
    .where(and(eq(invites.id, inviteId), eq(invites.workspaceId, member.workspaceId), isNull(invites.acceptedAt)))
    .returning({ id: invites.id });
  if (!gone.length) throw new Refusal("That invite is no longer waiting. Reload the page.");
}

/** Invites that can still be used. The database shows them to owners only. */
export async function pendingInvites(tx: Db, member: Member): Promise<PendingInvite[]> {
  const rows = await tx
    .select({ id: invites.id, email: invites.email, role: invites.role, expiresAt: invites.expiresAt })
    .from(invites)
    .where(and(eq(invites.workspaceId, member.workspaceId), isNull(invites.acceptedAt), gt(invites.expiresAt, now())))
    .orderBy(asc(invites.createdAt));
  return rows.map(({ expiresAt, ...row }) => ({ ...row, expiresOn: localDate(expiresAt, member.timezone) }));
}

const membershipOf = (member: Member, userId: string) =>
  and(eq(memberships.workspaceId, member.workspaceId), eq(memberships.userId, userId));

function refuseNothingChanged(changed: unknown[]) {
  if (!changed.length) throw new Refusal("Nothing was changed. Reload the page.");
}

export async function changeRole(tx: Db, member: Member, userId: string, role: Role): Promise<void> {
  refuseUnlessOwner(member, OWNERS_CHANGE_PEOPLE);
  const changed = await tx
    .update(memberships)
    .set({ role })
    .where(membershipOf(member, userId))
    .returning({ userId: memberships.userId });
  refuseNothingChanged(changed);
}

/** Takes someone off the team. The time they logged stays. */
export async function removeMember(tx: Db, member: Member, userId: string): Promise<void> {
  refuseUnlessOwner(member, OWNERS_CHANGE_PEOPLE);
  await stopTimerOf(tx, member, userId);
  const gone = await tx
    .delete(memberships)
    .where(membershipOf(member, userId))
    .returning({ userId: memberships.userId });
  refuseNothingChanged(gone);
}

/** Once removed they can't stop it, and a running timer blocks starting another anywhere. */
async function stopTimerOf(tx: Db, member: Member, userId: string) {
  const [running] = await tx
    .select({ id: timeEntries.id, startedAt: timeEntries.startedAt })
    .from(timeEntries)
    .where(
      and(eq(timeEntries.workspaceId, member.workspaceId), eq(timeEntries.userId, userId), isNull(timeEntries.minutes)),
    )
    .for("update");
  if (!running?.startedAt) return;
  const elapsed = Math.round((now().getTime() - running.startedAt.getTime()) / 60_000);
  const minutes = Math.min(24 * 60, Math.max(1, elapsed));
  const endedAt = new Date(running.startedAt.getTime() + minutes * 60_000);
  await tx
    .update(timeEntries)
    .set({ minutes, endedAt, sourceLabel: "Stopped when removed" })
    .where(eq(timeEntries.id, running.id));
}

const inWeek = (member: Member, monday: string) =>
  and(
    eq(timeEntries.workspaceId, member.workspaceId),
    gte(timeEntries.workDate, monday),
    lte(timeEntries.workDate, addDays(monday, 6)),
    isNotNull(timeEntries.minutes),
  );

/** The join that finds the invoice an entry is on, if it is on one. */
const liveBilling = and(eq(billedTime.timeEntryId, timeEntries.id), isNull(billedTime.releasedAt));

/** Everyone on the team with their week. */
export async function weekOf(tx: Db, member: Member, monday: string): Promise<Teammate[]> {
  const people = await tx
    .select({ userId: memberships.userId, role: memberships.role, name: profiles.name, email: profiles.email })
    .from(memberships)
    .innerJoin(profiles, eq(profiles.id, memberships.userId))
    .where(eq(memberships.workspaceId, member.workspaceId))
    .orderBy(asc(memberships.createdAt), asc(profiles.name));
  const left = await tx
    .selectDistinct({ userId: timeEntries.userId, role: sql<null>`null`, name: profiles.name, email: profiles.email })
    .from(timeEntries)
    .innerJoin(profiles, eq(profiles.id, timeEntries.userId))
    .where(
      and(
        inWeek(member, monday),
        notInArray(
          timeEntries.userId,
          people.map((person) => person.userId),
        ),
      ),
    );
  const open = sql`${billedTime.id} is null`;
  const approved = sql`${timeEntries.approvedAt} is not null`;
  const sumWhere = (condition = sql`true`) =>
    sql<number>`coalesce(sum(${timeEntries.minutes}) filter (where ${condition}), 0)`.mapWith(Number);
  const totals = await tx
    .select({
      userId: timeEntries.userId,
      minutes: sumWhere(),
      waiting: sumWhere(sql`not (${approved}) and ${open}`),
      approved: sumWhere(approved),
      reopenable: sumWhere(sql`${approved} and ${open}`),
    })
    .from(timeEntries)
    .leftJoin(billedTime, liveBilling)
    .where(inWeek(member, monday))
    .groupBy(timeEntries.userId);

  return [...people, ...left].map(({ userId, role, name, email }) => {
    const sums = totals.find((t) => t.userId === userId);
    const visible = member.canManage || userId === member.userId;
    return {
      userId,
      role,
      name: name || email,
      minutes: visible ? (sums?.minutes ?? 0) : null,
      waitingMinutes: sums?.waiting ?? 0,
      approved: !!sums?.approved && !sums.waiting,
      canReopen: !!sums?.reopenable,
    };
  });
}

/** Sets or clears the approval on one person's week. The database locks billed time, so it is left alone. */
async function stampWeek(
  tx: Db,
  member: Member,
  userId: string,
  monday: string,
  approval: { approvedAt: Date | null; approvedBy: string | null },
) {
  if (!member.canManage) throw new Refusal(MANAGERS_APPROVE);
  const changed = await tx
    .update(timeEntries)
    .set(approval)
    .where(
      and(
        inWeek(member, monday),
        eq(timeEntries.userId, userId),
        approval.approvedAt ? isNull(timeEntries.approvedAt) : isNotNull(timeEntries.approvedAt),
        notExists(tx.select().from(billedTime).where(liveBilling)),
      ),
    )
    .returning({ id: timeEntries.id });
  refuseNothingChanged(changed);
}

export const approveWeek = (tx: Db, member: Member, userId: string, monday: string): Promise<void> =>
  stampWeek(tx, member, userId, monday, { approvedAt: now(), approvedBy: member.userId });

export const reopenWeek = (tx: Db, member: Member, userId: string, monday: string): Promise<void> =>
  stampWeek(tx, member, userId, monday, { approvedAt: null, approvedBy: null });
