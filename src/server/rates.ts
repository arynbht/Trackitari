import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { billedTime, memberships, profiles, projectRates, projects, timeEntries } from "@/db/schema";
import { parseMoney } from "@/domain/money";
import { Refusal } from "./action";
import type { Member } from "./member";
import { nameOf } from "./teammates";

/**
 * Hours logged before anyone had set a rate were kept at $0. Once a client, a project or the business gets its
 * first rate, the ones on no live invoice take it. A rate that was set to $0 on purpose is left alone.
 */
export async function priceUnpriced(
  tx: Db,
  workspaceId: string,
  before: number | null | undefined,
  after: number | null | undefined,
): Promise<void> {
  if (before !== null || !after) return;
  const rate = sql`private.rate_for(${timeEntries.userId}, ${timeEntries.projectId})`;
  await tx
    .update(timeEntries)
    .set({ rateCents: rate })
    .where(
      and(
        eq(timeEntries.workspaceId, workspaceId),
        eq(timeEntries.billable, true),
        eq(timeEntries.rateCents, 0),
        sql`${rate} > 0`,
        sql`not exists (
          select 1 from ${billedTime} b where b.time_entry_id = ${timeEntries.id} and b.released_at is null
        )`,
      ),
    );
}

/** What was typed for an hourly rate, as cents. Empty means there is none of its own. */
export const typedRate = z
  .string()
  .trim()
  .transform((text, context) => {
    if (!text) return null;
    const cents = parseMoney(text);
    if (cents !== null) return cents;
    context.addIssue({ code: "custom", message: "Enter the hourly rate as an amount, such as 120 or 95.50." });
    return z.NEVER;
  });

/** `rateCents` is null for someone billed at the project's own rate. */
export type PersonRate = { userId: string; name: string; rateCents: number | null };

/** Everyone on the team, and what they are billed at on one project. Only for owners and managers. */
export async function personRates(tx: Db, member: Member, projectId: string): Promise<PersonRate[]> {
  if (!member.canManage) return [];
  return tx
    .select({ userId: memberships.userId, name: nameOf, rateCents: projectRates.rateCents })
    .from(memberships)
    .innerJoin(profiles, eq(profiles.id, memberships.userId))
    .leftJoin(projectRates, and(eq(projectRates.userId, memberships.userId), eq(projectRates.projectId, projectId)))
    .where(eq(memberships.workspaceId, member.workspaceId))
    .orderBy(asc(memberships.createdAt), asc(profiles.name));
}

type NewRate = { userId: string; rateCents: number | null };

/** Time already logged keeps its rate: the database sets it when the time is logged. */
export async function savePersonRates(tx: Db, member: Member, projectId: string, rates: NewRate[]): Promise<void> {
  if (!member.canManage) throw new Refusal("Only an owner or a manager can change a rate.");
  const [project] = await tx
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.workspaceId, member.workspaceId)));
  if (!project) throw new Refusal("That project isn't there any more. Reload the page.");
  const before = new Map((await personRates(tx, member, projectId)).map((row) => [row.userId, row.rateCents]));
  for (const { userId, rateCents } of rates) {
    if (!before.has(userId)) throw new Refusal("That person isn't on your team. Reload the page.");
    if (rateCents === before.get(userId)) continue;
    await tx.delete(projectRates).where(and(eq(projectRates.projectId, projectId), eq(projectRates.userId, userId)));
    if (rateCents !== null) {
      await tx.insert(projectRates).values({ workspaceId: member.workspaceId, projectId, userId, rateCents });
    }
    await priceUnpriced(tx, member.workspaceId, before.get(userId), rateCents);
  }
}
