import { and, eq, isNotNull, sql } from "drizzle-orm";
import { AGES, ageOf } from "@/domain/age";
import type { Earned } from "@/domain/bins";
import { formatMoney } from "@/domain/money";
import { sumOf, type Row, type Sheet } from "@/domain/sheet";
import { localDate } from "@/domain/time";
import type { Tx } from "../db";
import type { Me } from "../me";
import { agreedToBill, clients, projects, repeatsToBill, timeEntries } from "../schema";
import { canBill, entryCents } from "../unbilled";
import { openExpenses } from "./expenses-in";

type Open = Earned & { minutes: number };

const client = { clientId: clients.id, clientName: clients.name, color: clients.color };

const openHours = (tx: Tx): Promise<Open[]> =>
  tx
    .select({
      date: timeEntries.workDate,
      ...client,
      minutes: sql<number>`sum(${timeEntries.minutes})`,
      cents: sql<number>`sum(${entryCents})`,
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .where(canBill)
    .groupBy(timeEntries.workDate, clients.id);

/** Fixed prices on no invoice, as old as the last day anyone worked for them, or as the project. */
async function openPrices(tx: Tx, me: Me): Promise<Open[]> {
  const rows = await tx
    .select({
      worked: sql<string | null>`max(${timeEntries.workDate})`,
      startsOn: projects.startsOn,
      createdAt: projects.createdAt,
      ...client,
      cents: sql<number>`${projects.fixedCents}`,
    })
    .from(projects)
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .leftJoin(timeEntries, and(eq(timeEntries.projectId, projects.id), isNotNull(timeEntries.minutes)))
    .where(and(isNotNull(projects.fixedCents), sql`${projects.id} not in (select project_id from billed_prices)`))
    .groupBy(projects.id);
  return rows.map(({ worked, startsOn, createdAt, ...row }) => ({
    ...row,
    minutes: 0,
    date: worked ?? startsOn ?? localDate(createdAt, me.timezone),
  }));
}

/** Fixed amounts agreed beside hours, as old as the yes. */
const openAgreed = async (tx: Tx, me: Me): Promise<Open[]> => {
  const rows = await tx
    .select({ at: agreedToBill.answeredAt, ...client, cents: agreedToBill.amountCents })
    .from(agreedToBill)
    .innerJoin(clients, eq(clients.id, agreedToBill.clientId));
  return rows.map(({ at, ...row }) => ({ ...row, minutes: 0, date: localDate(at, me.timezone) }));
};

/** What clients still have to pay back, as old as the day it was spent. */
const openSpent = async (tx: Tx): Promise<Open[]> =>
  (await openExpenses(tx, null)).flatMap(({ client, date, chargeCents }) =>
    client
      ? [{ date, clientId: client.id, clientName: client.name, color: client.color, minutes: 0, cents: chargeCents }]
      : [],
  );

/** What repeating bills put on invoices that were canceled, as old as the day each was due. */
const openRepeats = (tx: Tx): Promise<Open[]> =>
  tx
    .select({ date: repeatsToBill.dueOn, ...client, minutes: sql<number>`0`, cents: repeatsToBill.amountCents })
    .from(repeatsToBill)
    .innerJoin(clients, eq(clients.id, repeatsToBill.clientId));

const sum = (rows: { cents: number }[]) => rows.reduce((all, row) => all + row.cents, 0);

/** How old the work is that nobody has been billed for, by client. */
export async function openWorkReport(tx: Tx, me: Me, today: string) {
  const open = [
    ...(await openHours(tx)),
    ...(await openPrices(tx, me)),
    ...(await openAgreed(tx, me)),
    ...(await openSpent(tx)),
    ...(await openRepeats(tx)),
  ].filter((row) => row.cents || row.minutes);
  const rows = [...Map.groupBy(open, (row) => row.clientId)]
    .map(([clientId, mine]): Row => {
      const ages = AGES.map((_, age) => sum(mine.filter((row) => ageOf(row.date, today) === age)) || null);
      const minutes = mine.reduce((all, row) => all + row.minutes, 0) || null;
      const [first] = mine;
      return {
        key: clientId,
        color: first?.color,
        href: `/clients/${clientId}`,
        cells: [first?.clientName ?? "", minutes, ...ages, sum(mine)],
      };
    })
    .sort((a, b) => Number(b.cells.at(-1)) - Number(a.cells.at(-1)));
  const money = [...AGES, "Not billed"];
  const sheet: Sheet = {
    title: "Not billed yet, by age",
    about: [
      "Finished work, and expenses the client pays back, that are on no numbered invoice, by the day of each. What is on a draft is still here.",
      "A fixed price is as old as the last day you worked for it, and its hours aren't counted as well.",
      "A fixed amount agreed beside hours is as old as the day the client said yes.",
      "A repeating bill is here when its invoice was canceled, until it is on a draft again.",
    ],
    file: `Not billed ${today}`,
    days: [today, today],
    currency: me.currency,
    groups: [],
    columns: [
      { name: "Client", kind: "text" },
      { name: "Hours", kind: "hours" },
      ...money.map((name) => ({ name, kind: "money" as const })),
    ],
    sections: [{ group: [], rows }],
    total: rows.length > 1 ? ["Everyone", ...[1, 2, 3, 4, 5, 6].map((column) => sumOf(rows, column))] : undefined,
  };
  return { ...say(open, me.currency, today), sheet, open };
}

function say(open: Open[], currency: string, today: string): { title: string; attention?: string } {
  if (!open.length) return { title: "Everything you have finished is on an invoice." };
  const old = open.filter((row) => ageOf(row.date, today) > 0);
  return {
    title: `${formatMoney(sum(open), currency)} is not billed yet.`,
    attention: sum(old) ? `${formatMoney(sum(old), currency)} of it is over 30 days old.` : undefined,
  };
}
