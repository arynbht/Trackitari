import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "@/db/client";
import { billedTime, invoices, timeEntries } from "@/db/schema";
import { lockedBecause } from "@/domain/locked";
import { Refusal } from "./action";
import type { Member } from "./member";

type Entry = typeof timeEntries.$inferSelect;

/**
 * The entries with these ids that the person can reach, held until the change is saved. Refuses when
 * any is billed or approved. The database refuses that too, but a manager's approved time only here.
 */
export async function changeable(tx: Db, member: Member, ids: string[]): Promise<Entry[]> {
  const rows = await tx
    .select({ entry: timeEntries, billedId: billedTime.id })
    .from(timeEntries)
    .leftJoin(billedTime, and(eq(billedTime.timeEntryId, timeEntries.id), isNull(billedTime.releasedAt)))
    .where(and(inArray(timeEntries.id, ids), eq(timeEntries.workspaceId, member.workspaceId)))
    .for("update", { of: timeEntries });
  const billed = rows.filter((row) => row.billedId).length;
  const approved = rows.filter((row) => !row.billedId && row.entry.approvedAt).length;
  const why = lockedBecause({ all: rows.length, billed, approved });
  if (why) throw new Refusal(why);
  return rows.map((row) => row.entry);
}

/** A void invoice keeps its lines, so the time behind them is kept with it. */
export async function refuseVoided(tx: Db, ids: string[]): Promise<void> {
  const [was] = await tx
    .select({ number: invoices.number })
    .from(billedTime)
    .innerJoin(invoices, eq(invoices.id, billedTime.invoiceId))
    .where(inArray(billedTime.timeEntryId, ids))
    .limit(1);
  if (!was) return;
  const which = ids.length === 1 ? "This time was" : "Some of this time was";
  throw new Refusal(`${which} on ${was.number}, which is void, so it stays on record. You can mark it not billable.`);
}
