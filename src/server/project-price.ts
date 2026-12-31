import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { billedPrices, billedTime, invoices, timeEntries } from "@/db/schema";
import { Refusal } from "./action";
import type { Member } from "./member";

/** Refuses a change of a project's fixed price that would leave an invoice wrong. Undefined leaves the price alone. */
export async function beforePrice(tx: Db, projectId: string, before: number | null, after: number | null | undefined) {
  if (after === undefined || after === before) return;
  await refuseBilledPrice(tx, projectId);
  if (after && !before) await refuseDraftedTime(tx, projectId);
}

type Terms = { fixedCents?: number | null; billable: boolean };

/** Lets the hours follow, once the price has come or gone. */
export async function afterPrice(tx: Db, member: Member, projectId: string, before: number | null, now: Terms) {
  if (now.fixedCents && !before) await coverLogged(tx, member, projectId);
  if (before && now.fixedCents === null && now.billable) await uncover(tx, member, projectId);
}

async function refuseBilledPrice(tx: Db, projectId: string) {
  const [billed] = await tx
    .select({ number: invoices.number })
    .from(billedPrices)
    .innerJoin(invoices, eq(invoices.id, billedPrices.invoiceId))
    .where(and(eq(billedPrices.projectId, projectId), isNull(billedPrices.releasedAt)));
  if (billed) throw new Refusal(`The price is already on ${billed.number ?? "a draft invoice"}, so it can't change.`);
}

/** Time from before there was a price, so the client isn't charged for it twice. */
async function coverLogged(tx: Db, member: Member, projectId: string) {
  await tx
    .update(timeEntries)
    .set({ billable: false, covered: true })
    .where(and(unbilledOn(member, projectId), eq(timeEntries.billable, true)));
}

/** The price was never billed, or it couldn't go, so the time it covered is billed by the hour instead. */
async function uncover(tx: Db, member: Member, projectId: string) {
  await tx
    .update(timeEntries)
    .set({ billable: true, covered: false })
    .where(and(unbilledOn(member, projectId), eq(timeEntries.covered, true)));
}

const unbilledOn = (member: Member, projectId: string) =>
  and(
    eq(timeEntries.workspaceId, member.workspaceId),
    eq(timeEntries.projectId, projectId),
    sql`not exists (
      select 1 from ${billedTime} b where b.time_entry_id = ${timeEntries.id} and b.released_at is null
    )`,
  );

/** Its hours and its price would both be billed. Whether they should be is for the person to say. */
async function refuseDraftedTime(tx: Db, projectId: string) {
  const [drafted] = await tx
    .select({ id: invoices.id })
    .from(billedTime)
    .innerJoin(invoices, and(eq(invoices.id, billedTime.invoiceId), isNull(invoices.sentAt)))
    .innerJoin(timeEntries, eq(timeEntries.id, billedTime.timeEntryId))
    .where(eq(timeEntries.projectId, projectId))
    .limit(1);
  if (!drafted) return;
  throw new Refusal(
    "Some of its time is on a draft invoice. Send that first to charge for it as well as the price, or take it off.",
  );
}
