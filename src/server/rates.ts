import "server-only";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { billedTime, timeEntries } from "@/db/schema";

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
