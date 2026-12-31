import "server-only";
import { and, eq, gte, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { clients, invoiceTotals } from "@/db/schema";
import type { Earned } from "@/domain/bins";
import { formatMoney } from "@/domain/money";
import { formatMonth, monthFrom } from "@/domain/month-start";
import type { Period } from "@/domain/period";
import { shareOf, sumOf, type Row, type Sheet } from "@/domain/sheet";
import { addDays } from "@/domain/time";
import type { Member } from "../member";
import { refuseMember } from "./managers";

/** The twelve months that end with the one asked for as `?end=2026-12`, or with this one. */
export function twelveMonths(params: unknown, today: string): Period {
  const { end } = z
    .object({
      end: z
        .string()
        .regex(/^(19[7-9]|20\d)\d-(0[1-9]|1[0-2])$/)
        .catch(today.slice(0, 7)),
    })
    .parse(params);
  return { from: monthFrom(`${end}-01`, -11), to: addDays(monthFrom(`${end}-01`, 1), -1) };
}

/** What sent invoices came to before tax, less credits, by client and month. */
async function billedByMonth(tx: Db, member: Member, { from, to }: Period): Promise<(Earned & { credit: boolean })[]> {
  const month = sql<string>`to_char(${invoiceTotals.issueDate}, 'YYYY-MM-01')`;
  const net = sql`${invoiceTotals.subtotalCents} - ${invoiceTotals.discountCents}`;
  const credit = sql<boolean>`${invoiceTotals.kind} = 'credit'`;
  return tx
    .select({
      date: month,
      clientId: clients.id,
      clientName: clients.name,
      color: clients.color,
      credit,
      cents: sql<number>`sum(case when ${credit} then -(${net}) else ${net} end)`.mapWith(Number),
    })
    .from(invoiceTotals)
    .innerJoin(clients, eq(clients.id, invoiceTotals.clientId))
    .where(
      and(
        eq(invoiceTotals.workspaceId, member.workspaceId),
        eq(invoiceTotals.currency, member.currency),
        isNotNull(invoiceTotals.sentAt),
        isNull(invoiceTotals.voidedAt),
        gte(invoiceTotals.issueDate, from),
        lte(invoiceTotals.issueDate, to),
      ),
    )
    .groupBy(month, clients.id, credit);
}

const sum = (rows: { cents: number }[]) => rows.reduce((all, row) => all + row.cents, 0);

/** What each client brought in, month by month. */
export async function monthsReport(tx: Db, member: Member, period: Period) {
  refuseMember(member);
  const billed = await billedByMonth(tx, member, period);
  const months = Array.from({ length: 12 }, (_, i) => monthFrom(period.from, i));
  const rows = [...new Map(billed.map((row) => [row.clientId, row])).values()]
    .map(({ clientId, clientName, color }): Row => {
      const mine = billed.filter((row) => row.clientId === clientId);
      const each = months.map((month) => sum(mine.filter((row) => row.date === month)) || null);
      return { key: clientId, color, href: `/clients/${clientId}`, cells: [clientName, ...each, sum(mine)] };
    })
    .sort((a, b) => Number(b.cells[13]) - Number(a.cells[13]));
  const sheet: Sheet = {
    title: `Billed by client, ${formatMonth(period.from)} to ${formatMonth(period.to)}`,
    about: [
      "Sent invoices before tax, in the month they are dated. A credit comes off in its own month.",
      "A fixed price counts once, when it is invoiced, and the hours behind it don't.",
    ],
    days: [period.from, period.to],
    currency: member.currency,
    groups: [],
    columns: [
      { name: "Client", kind: "text" },
      ...months.map((month) => ({ name: formatMonth(month, "short"), kind: "money" as const })),
      { name: "Total", kind: "money" },
    ],
    sections: [{ group: [], rows }],
    total: ["Everyone", ...months.map((_, i) => sumOf(rows, i + 1)), sum(billed)],
  };
  return { ...say(rows, billed, member.currency, period), sheet, billed };
}

function say(rows: Row[], billed: { cents: number; credit: boolean }[], currency: string, { to }: Period) {
  const when = `in the twelve months to ${formatMonth(to)}`;
  const all = sum(billed);
  const back = -sum(billed.filter((row) => row.credit));
  if (!billed.length) return { title: `Nothing was billed ${when}.` };
  const title = `${formatMoney(all, currency)} billed ${when}${back ? `, after ${formatMoney(back, currency)} in credits` : ""}.`;
  const [most] = rows;
  const share = most && rows.length > 1 ? shareOf(Number(most.cells[13]), all) : null;
  return { title, attention: share !== null && share >= 40 ? `${most?.cells[0]} is ${share}% of it.` : undefined };
}
