import { asc, desc, eq, sql } from "drizzle-orm";
import type { Tx } from "./db";
import { clients, projects, timeEntries } from "./schema";

export type Unbilled = { clientId: string; clientName: string; color: string; minutes: number; cents: number };

/** What one entry comes to. `hourlyAmount` does the same sum. */
export const entryCents = sql<number>`cast(round(${timeEntries.chargeMinutes} * ${timeEntries.rateCents} / 60.0) as integer)`;

/** On an invoice that has its number and wasn't canceled, or billed before it was imported. Such time can't change. */
export const isBilled =
  sql<boolean>`(${timeEntries.billedElsewhere} or ${timeEntries.id} in (select time_entry_id from billed_time))`.mapWith(
    Boolean,
  );

/** Finished hours a client still has to be billed for. Hours behind a fixed price never are. */
export const canBill = sql`(${timeEntries.billable} and ${projects.fixedCents} is null and ${timeEntries.minutes} is not null and not ${isBilled})`;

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
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .where(canBill)
    .groupBy(clients.id)
    .orderBy(desc(cents), asc(clients.name));
}
