import "server-only";
import { and, asc, eq, gte, isNotNull, lte, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { clients, personTerms, profiles, projects, timeEntries } from "@/db/schema";
import { formatMoney, hourlyAmount } from "@/domain/money";
import { shareOut } from "@/domain/shares";
import type { Sheet } from "@/domain/sheet";
import { saySpan, type Span } from "@/domain/span";
import type { Member } from "../member";
import { isApproved } from "../unbilled";
import { personName } from "./earnings";
import { refuseMember } from "./managers";
import type { Slot } from "./people";

async function contractorWork(tx: Db, member: Member, span: Span) {
  const minutes = (when = sql`true`) =>
    sql<number>`coalesce(sum(${timeEntries.minutes}) filter (where ${when}), 0)`.mapWith(Number);
  return tx
    .select({
      personId: personTerms.userId,
      personName,
      payCents: personTerms.payCents,
      projectId: projects.id,
      projectName: projects.name,
      clientName: clients.name,
      color: clients.color,
      minutes: minutes(),
      waitingMinutes: minutes(sql`not ${isApproved}`),
    })
    .from(personTerms)
    .innerJoin(profiles, eq(profiles.id, personTerms.userId))
    .innerJoin(
      timeEntries,
      and(eq(timeEntries.userId, personTerms.userId), eq(timeEntries.workspaceId, personTerms.workspaceId)),
    )
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .where(
      and(
        eq(personTerms.workspaceId, member.workspaceId),
        eq(personTerms.contractor, true),
        isNotNull(timeEntries.minutes),
        gte(timeEntries.workDate, span.from),
        lte(timeEntries.workDate, span.to),
      ),
    )
    .groupBy(personTerms.userId, personTerms.payCents, profiles.id, projects.id, clients.id)
    .orderBy(asc(personName), asc(clients.name), asc(projects.name));
}

type Work = Awaited<ReturnType<typeof contractorWork>>[number];

const total = (rows: Work[], what: "minutes" | "waitingMinutes") => rows.reduce((sum, row) => sum + row[what], 0);

/** One contractor. What they are owed is worked out once, on all their hours, and then split by project. */
function owedTo(mine: Work[], currency: string) {
  const [first] = mine;
  const pay = first?.payCents ?? null;
  const minutes = total(mine, "minutes");
  const waiting = total(mine, "waitingMinutes");
  const owed = pay === null ? null : hourlyAmount(minutes, pay);
  const parts = shareOut(
    owed ?? 0,
    mine.map((row) => row.minutes),
  );
  return {
    owed,
    waitingCents: pay === null ? 0 : hourlyAmount(waiting, pay),
    minutes,
    waiting,
    section: {
      group: [first?.personName ?? ""],
      detail: pay === null ? "No pay set" : `${formatMoney(pay, currency)} an hour`,
      rows: mine.map((row, i) => ({
        key: `${row.personId} ${row.projectId}`,
        color: row.color,
        cells: [
          row.projectName,
          row.clientName,
          row.minutes,
          row.waitingMinutes,
          owed === null ? null : (parts[i] ?? 0),
        ],
      })),
      total: ["", null, minutes, waiting, owed],
    },
    slot: {
      id: first?.personId ?? "",
      name: first?.personName ?? "",
      detail: owed === null ? "No pay set" : formatMoney(owed, currency),
      blocks: mine.map((row) => ({
        id: row.projectId,
        name: row.projectName,
        color: row.color,
        minutes: row.minutes,
        hourCents: pay,
      })),
    } satisfies Slot,
  };
}

/** What each contractor is owed for the time they logged, whether or not a client pays for it. */
export async function contractorsReport(tx: Db, member: Member, span: Span) {
  refuseMember(member);
  const work = await contractorWork(tx, member, span);
  const people = [...Map.groupBy(work, (row) => row.personId).values()].map((mine) => owedTo(mine, member.currency));
  const owed = people.reduce((sum, person) => sum + (person.owed ?? 0), 0);
  const waitingCents = people.reduce((sum, person) => sum + person.waitingCents, 0);
  const sheet: Sheet = {
    title: `Owed to contractors ${saySpan(span)}`,
    about: [
      "All the hours they logged, billable or not, times what they are paid for one today.",
      "Trackitari doesn't record what you have paid them, so take that off yourself.",
    ],
    days: [span.from, span.to],
    currency: member.currency,
    groups: ["Contractor"],
    columns: [
      { name: "Project", kind: "text" },
      { name: "Client", kind: "text" },
      { name: "Hours", kind: "hours" },
      { name: "Not approved yet", kind: "hours" },
      { name: "Owed", kind: "money" },
    ],
    sections: people.map((person) => person.section),
    total:
      people.length > 1
        ? [
            "Everyone",
            null,
            total(work, "minutes"),
            total(work, "waitingMinutes"),
            people.some((p) => p.owed !== null) ? owed : null,
          ]
        : undefined,
  };
  const money = (cents: number) => formatMoney(cents, member.currency);
  const when = saySpan(span);
  return {
    title: people.length
      ? `${money(owed)} owed to contractors for their time ${when}.`
      : `No contractor logged time ${when}.`,
    attention: unapproved(waitingCents, owed, money),
    sheet,
    slots: people.map((person) => person.slot),
  };
}

function unapproved(waitingCents: number, owed: number, money: (cents: number) => string): string | undefined {
  if (!waitingCents) return undefined;
  return waitingCents === owed
    ? "Nobody has approved those hours yet."
    : `${money(waitingCents)} of it is for hours nobody has approved.`;
}
