import "server-only";
import { and, eq, gte, isNotNull, isNull, lte, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import {
  billedPrices,
  billedTime,
  clients,
  invoiceLines,
  invoices,
  invoiceTotals,
  profiles,
  projects,
  timeEntries,
} from "@/db/schema";
import type { Period } from "@/domain/period";
import { shareOut } from "@/domain/shares";
import type { Member } from "../member";

/** What one person did on one project on one day, and what it earned. */
export type Earning = {
  day: string;
  personId: string;
  personName: string;
  projectId: string;
  projectName: string;
  clientId: string;
  clientName: string;
  color: string;
  minutes: number;
  /** Hours on a fixed price are paid for too, so they count. */
  billableMinutes: number;
  /** Both amounts are zero for a member, who isn't shown what their hours are billed at. */
  earnedCents: number;
  /** The part of it on a sent invoice. */
  invoicedCents: number;
};

export const personName = sql<string>`coalesce(nullif(${profiles.name}, ''), ${profiles.email}, 'Someone who left')`;

const NOBODY = { personId: "nobody", personName: "Nobody logged time" };

/**
 * What is kept of an amount on its invoice, once the invoice's discount and its credits have each taken
 * the same share of everything on it. An amount on no invoice is kept whole.
 */
const kept = (cents: ReturnType<typeof sql>) =>
  sql`round(${cents}
    * coalesce(1 - ${invoiceTotals.discountCents}::numeric / nullif(${invoiceTotals.subtotalCents}, 0), 1)
    * coalesce(1 - ${invoiceTotals.creditedCents}::numeric / nullif(${invoiceTotals.totalCents}, 0), 1))`;

const hoursWorth = sql`round(${timeEntries.chargeMinutes}::numeric * ${timeEntries.rateCents} / 60)`;

/** Hours are worth their rate, unless a fixed price is charged in their place. Hours already invoiced were charged. */
const isPaidByTheHour = sql`${timeEntries.billable} and (${projects.fixedCents} is null or ${invoices.id} is not null)`;

const sum = (value: ReturnType<typeof sql>, when: ReturnType<typeof sql>) =>
  sql<number>`coalesce(sum(${value}) filter (where ${when}), 0)`.mapWith(Number);

async function earnedByHours(tx: Db, member: Member, { from, to }: Period): Promise<Earning[]> {
  const worth = kept(hoursWorth);
  return tx
    .select({
      day: timeEntries.workDate,
      personId: timeEntries.userId,
      personName,
      projectId: projects.id,
      projectName: projects.name,
      clientId: clients.id,
      clientName: clients.name,
      color: clients.color,
      minutes: sum(sql`${timeEntries.minutes}`, sql`true`),
      billableMinutes: sum(
        sql`${timeEntries.minutes}`,
        sql`${timeEntries.billable} or ${projects.fixedCents} is not null`,
      ),
      earnedCents: sum(worth, isPaidByTheHour),
      invoicedCents: sum(worth, sql`${timeEntries.billable} and ${invoices.id} is not null`),
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(profiles, eq(profiles.id, timeEntries.userId))
    .leftJoin(billedTime, and(eq(billedTime.timeEntryId, timeEntries.id), isNull(billedTime.releasedAt)))
    .leftJoin(invoices, and(eq(invoices.id, billedTime.invoiceId), isNotNull(invoices.sentAt)))
    .leftJoin(invoiceTotals, eq(invoiceTotals.invoiceId, invoices.id))
    .where(
      and(
        eq(timeEntries.workspaceId, member.workspaceId),
        isNotNull(timeEntries.minutes),
        gte(timeEntries.workDate, from),
        lte(timeEntries.workDate, to),
      ),
    )
    .groupBy(timeEntries.workDate, timeEntries.userId, profiles.id, projects.id, clients.id);
}

/** The price on the invoice, if a line says it, and otherwise the price that was agreed. */
const price = sql`coalesce(${invoiceLines.amountCents}, ${projects.fixedCents})::numeric`;

/** Fixed prices on sent invoices. Each is billed once, on the day its invoice is dated. */
export async function pricesInvoiced(tx: Db, member: Member, { from, to }: Period) {
  return tx
    .select({
      day: invoices.issueDate,
      projectId: projects.id,
      projectName: projects.name,
      clientId: clients.id,
      clientName: clients.name,
      color: clients.color,
      cents: sql<number>`${price}`.mapWith(Number),
      keptCents: sql<number>`${kept(price)}`.mapWith(Number),
    })
    .from(billedPrices)
    .innerJoin(invoices, and(eq(invoices.id, billedPrices.invoiceId), isNotNull(invoices.sentAt)))
    .innerJoin(invoiceTotals, eq(invoiceTotals.invoiceId, invoices.id))
    .innerJoin(projects, eq(projects.id, billedPrices.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(invoiceLines, eq(invoiceLines.id, billedPrices.lineId))
    .where(
      and(
        eq(billedPrices.workspaceId, member.workspaceId),
        isNull(billedPrices.releasedAt),
        gte(invoices.issueDate, from),
        lte(invoices.issueDate, to),
      ),
    );
}

/** Who worked on a project up to a day, for sharing its price between them. */
async function workersOn(tx: Db, projectId: string, until: string) {
  return tx
    .select({ personId: timeEntries.userId, personName, minutes: sum(sql`${timeEntries.minutes}`, sql`true`) })
    .from(timeEntries)
    .leftJoin(profiles, eq(profiles.id, timeEntries.userId))
    .where(and(eq(timeEntries.projectId, projectId), isNotNull(timeEntries.minutes), lte(timeEntries.workDate, until)))
    .groupBy(timeEntries.userId, profiles.id)
    .orderBy(timeEntries.userId);
}

async function earnedByPrices(tx: Db, member: Member, period: Period): Promise<Earning[]> {
  const rows: Earning[] = [];
  for (const { keptCents, ...about } of await pricesInvoiced(tx, member, period)) {
    const workers = await workersOn(tx, about.projectId, about.day);
    const people = workers.length ? workers : [{ ...NOBODY, minutes: 1 }];
    const shares = shareOut(
      keptCents,
      people.map((person) => person.minutes),
    );
    people.forEach(({ personId, personName: name }, i) => {
      const share = shares[i] ?? 0;
      const none = { minutes: 0, billableMinutes: 0 };
      rows.push({ ...about, ...none, personId, personName: name, earnedCents: share, invoicedCents: share });
    });
  }
  return rows;
}

/** Everything earned in a period, in the smallest pieces any report needs, so every report adds up the same. */
export async function earnings(tx: Db, member: Member, period: Period): Promise<Earning[]> {
  const byHours = await earnedByHours(tx, member, period);
  if (!member.canManage) return byHours.map((row) => ({ ...row, earnedCents: 0, invoicedCents: 0 }));
  return [...byHours, ...(await earnedByPrices(tx, member, period))];
}
