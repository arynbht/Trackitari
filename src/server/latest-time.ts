import "server-only";
import { and, count, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { billedTime, clients, invoiceTotals, profiles, projects, timeEntries } from "@/db/schema";
import { blockAmount, type Block } from "@/domain/day";
import { minuteOfDay } from "@/domain/time";
import type { Member } from "./member";
import { nameOf } from "./teammates";
import { isApproved } from "./unbilled";

/** Where some time stands on its way to being paid for. */
export type Standing =
  { kind: "free" | "waiting" | "open" | "draft" } | { kind: "sent" | "paid"; invoiceId: string; number: string };

export type LatestEntry = {
  date: string;
  /** What the window that changes time needs. */
  block: Block;
  who: string;
  /** What the client is charged. Null for a member. */
  cents: number | null;
  /** Null for a member, who can't see invoices. */
  standing: Standing | null;
};

export type LatestTime = { entries: LatestEntry[]; count: number };

/** The last finished time on a client or one of their projects. A member's is only their own. */
export async function latestTime(
  tx: Db,
  member: Member,
  which: { clientId: string } | { projectId: string },
  most: number,
): Promise<LatestTime> {
  const chosen = and(
    eq(timeEntries.workspaceId, member.workspaceId),
    isNotNull(timeEntries.minutes),
    "clientId" in which ? eq(projects.clientId, which.clientId) : eq(timeEntries.projectId, which.projectId),
  );
  const rows = await tx
    .select({
      entry: timeEntries,
      projectName: projects.name,
      clientName: clients.name,
      color: clients.color,
      who: nameOf,
      approved: sql<boolean>`${isApproved}`,
      priced: isNotNull(projects.fixedCents).mapWith(Boolean),
      invoiceId: billedTime.invoiceId,
      number: invoiceTotals.number,
      status: invoiceTotals.status,
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(profiles, eq(profiles.id, timeEntries.userId))
    .leftJoin(billedTime, and(eq(billedTime.timeEntryId, timeEntries.id), isNull(billedTime.releasedAt)))
    .leftJoin(invoiceTotals, eq(invoiceTotals.invoiceId, billedTime.invoiceId))
    .where(chosen)
    .orderBy(
      desc(timeEntries.workDate),
      sql`${timeEntries.startedAt} desc nulls last`,
      desc(timeEntries.createdAt),
      desc(timeEntries.id),
    )
    .limit(most);
  const [all] = await tx
    .select({ entries: count() })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .where(chosen);
  const entries = rows.map((row): LatestEntry => {
    const { entry, projectName, clientName, color, who } = row;
    const block: Block = {
      id: entry.id,
      kind: "done",
      projectId: entry.projectId,
      projectName,
      clientName,
      color,
      start: entry.startedAt && minuteOfDay(entry.startedAt, member.timezone),
      minutes: entry.minutes ?? 0,
      chargeMinutes: entry.chargeMinutes ?? 0,
      billable: entry.billable,
      rateCents: member.canManage && entry.billable ? entry.rateCents : 0,
      note: entry.note,
      source: entry.sourceLabel,
      billed: row.invoiceId !== null,
    };
    return {
      date: entry.workDate,
      block,
      who,
      cents: member.canManage ? blockAmount(block) : null,
      standing: member.canManage ? standingOf(entry.billable && !row.priced, row) : null,
    };
  });
  return { entries, count: all?.entries ?? 0 };
}

type Billed = { approved: boolean; invoiceId: string | null; number: string | null; status: string | null };

function standingOf(billable: boolean, { approved, invoiceId, number, status }: Billed): Standing {
  if (invoiceId && status === "draft") return { kind: "draft" };
  if (invoiceId) return { kind: status === "paid" ? "paid" : "sent", invoiceId, number: number ?? "" };
  if (!billable) return { kind: "free" };
  return { kind: approved ? "open" : "waiting" };
}
