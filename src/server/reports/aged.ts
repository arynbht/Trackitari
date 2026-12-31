import "server-only";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { billedExpenses, billedPrices, billedTime, clients, expenses, projects, timeEntries } from "@/db/schema";
import { AGES, ageOf } from "@/domain/age";
import type { Earned } from "@/domain/bins";
import { formatMoney } from "@/domain/money";
import { sumOf, type Row, type Sheet } from "@/domain/sheet";
import type { Member } from "../member";
import { isApproved } from "../unbilled";
import { refuseMember } from "./managers";

type Open = Earned & { waiting: boolean };

const client = { clientId: clients.id, clientName: clients.name, color: clients.color };

/** Billable hours on no invoice, day by day, and whether someone still has to approve them. */
async function openHours(tx: Db, member: Member): Promise<Open[]> {
  const waiting = sql<boolean>`not ${isApproved}`;
  return tx
    .select({
      date: timeEntries.workDate,
      ...client,
      waiting,
      cents: sql<number>`sum(round(${timeEntries.chargeMinutes}::numeric * ${timeEntries.rateCents} / 60))`.mapWith(
        Number,
      ),
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(billedTime, and(eq(billedTime.timeEntryId, timeEntries.id), isNull(billedTime.releasedAt)))
    .where(
      and(
        eq(timeEntries.workspaceId, member.workspaceId),
        eq(timeEntries.billable, true),
        isNotNull(timeEntries.minutes),
        isNull(billedTime.id),
        isNull(projects.fixedCents),
      ),
    )
    .groupBy(timeEntries.workDate, clients.id, waiting);
}

async function openExpenses(tx: Db, member: Member): Promise<Open[]> {
  return tx
    .select({ date: expenses.spentOn, ...client, waiting: sql<boolean>`false`, cents: expenses.amountCents })
    .from(expenses)
    .innerJoin(projects, eq(projects.id, expenses.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(billedExpenses, and(eq(billedExpenses.expenseId, expenses.id), isNull(billedExpenses.releasedAt)))
    .where(and(eq(expenses.workspaceId, member.workspaceId), eq(expenses.billable, true), isNull(billedExpenses.id)));
}

/** Fixed prices on no invoice, as old as the last day anyone worked for them, or as the project. */
async function openPrices(tx: Db, member: Member): Promise<Open[]> {
  return tx
    .select({
      date: sql<string>`coalesce(max(${timeEntries.workDate}), ${projects.startsOn}, ${projects.createdAt}::date)::text`,
      ...client,
      waiting: sql<boolean>`false`,
      cents: sql<number>`${projects.fixedCents}`.mapWith(Number),
    })
    .from(projects)
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(timeEntries, and(eq(timeEntries.projectId, projects.id), isNotNull(timeEntries.minutes)))
    .leftJoin(billedPrices, and(eq(billedPrices.projectId, projects.id), isNull(billedPrices.releasedAt)))
    .where(and(eq(projects.workspaceId, member.workspaceId), isNotNull(projects.fixedCents), isNull(billedPrices.id)))
    .groupBy(projects.id, clients.id);
}

const sum = (rows: { cents: number }[]) => rows.reduce((all, row) => all + row.cents, 0);

/** How old the work is that nobody has been billed for, by client. */
export async function agedReport(tx: Db, member: Member, today: string) {
  refuseMember(member);
  const all = [
    ...(await openHours(tx, member)),
    ...(await openExpenses(tx, member)),
    ...(await openPrices(tx, member)),
  ];
  const open = all.filter((row) => row.cents && !row.waiting);
  const waiting = all.filter((row) => row.cents && row.waiting);
  const rows = [...new Map(all.filter((row) => row.cents).map((row) => [row.clientId, row])).values()]
    .map(({ clientId, clientName, color }): Row => {
      const mine = open.filter((row) => row.clientId === clientId);
      const ages = AGES.map((_, age) => sum(mine.filter((row) => ageOf(row.date, today) === age)) || null);
      const held = sum(waiting.filter((row) => row.clientId === clientId)) || null;
      return { key: clientId, color, href: `/clients/${clientId}`, cells: [clientName, ...ages, sum(mine), held] };
    })
    .sort((a, b) => Number(b.cells[5]) - Number(a.cells[5]));
  const columns = [...AGES, "Can be billed", "Needs approval first"];
  const sheet: Sheet = {
    title: "Not billed yet, by age",
    about: [
      "Hours and costs that are on no invoice, by the day they were worked or paid. Hours nobody has approved are apart.",
      "A fixed price is as old as the last day anyone worked for it, or as its project if nobody has, and its hours are not counted as well.",
    ],
    days: [today],
    currency: member.currency,
    groups: [],
    columns: [{ name: "Client", kind: "text" }, ...columns.map((name) => ({ name, kind: "money" as const }))],
    sections: [{ group: [], rows }],
    total: ["Everyone", ...columns.map((_, i) => sumOf(rows, i + 1))],
  };
  return { ...say(open, waiting, member.currency, today), sheet, open };
}

function say(open: Open[], waiting: Open[], currency: string, today: string) {
  const money = (rows: Open[]) => formatMoney(sum(rows), currency);
  const old = open.filter((row) => ageOf(row.date, today) > 0);
  if (!open.length && !waiting.length) return { title: "Everything you have finished is on an invoice." };
  if (!open.length) return { title: `${money(waiting)} needs approval before it can be billed.` };
  const attention = old.length ? `${money(old)} of it is over 30 days old.` : undefined;
  return { title: `${money(open)} is not billed yet.`, attention };
}
