import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Tx } from "./db";
import { clients, projects, timeEntries } from "./schema";

export type Unbilled = { clientId: string; clientName: string; color: string; minutes: number; cents: number };

/** What one entry comes to. `hourlyAmount` does the same sum. */
export const entryCents = sql<number>`cast(round(${timeEntries.chargeMinutes} * ${timeEntries.rateCents} / 60.0) as integer)`;

/** Finished hours a client pays for. Hours behind a fixed price never are. */
export const canBill = sql`(${timeEntries.billable} and ${projects.fixedCents} is null and ${timeEntries.minutes} is not null)`;

/** What hasn't been billed, by client, the largest first. */
export async function unbilledByClient(tx: Tx): Promise<Unbilled[]> {
  const cents = sql<number>`sum(${entryCents})`;
  return tx
    .select({
      clientId: clients.id,
      clientName: clients.name,
      color: clients.color,
      minutes: sql<number>`sum(${timeEntries.minutes})`,
      cents,
    })
    .from(timeEntries)
    .innerJoin(projects, and(eq(projects.id, timeEntries.projectId), isNull(projects.fixedCents)))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .where(and(eq(timeEntries.billable, true), isNotNull(timeEntries.minutes)))
    .groupBy(clients.id)
    .orderBy(desc(cents), asc(clients.name));
}
