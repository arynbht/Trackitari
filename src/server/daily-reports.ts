import "server-only";
import { and, asc, desc, eq, gte, isNotNull, isNull, lt, lte, ne } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { clients, dailyReports, memberships, profiles, projects, timeEntries } from "@/db/schema";
import type { Sheet } from "@/domain/sheet";
import { saySpan, type Span } from "@/domain/span";
import { addDays, formatMinutes, localDate } from "@/domain/time";
import { Refusal } from "./action";
import { now } from "./clock";
import type { Member } from "./member";
import { personName } from "./reports/earnings";

export type DailyReport = {
  userId: string;
  name: string;
  day: string;
  did: string;
  next: string;
  blocked: string;
  /** What was in the way has been sorted. */
  sorted: boolean;
};

const words = z.string().trim().max(4000, "That is too long. Keep each part under 4,000 characters.");

export const reportForm = z
  .object({ day: z.iso.date(), did: words, next: words, blocked: words })
  .refine(({ did, next, blocked }) => did || next || blocked, "Write something in at least one part first.");

export type ReportInput = z.output<typeof reportForm>;

const columns = {
  userId: dailyReports.userId,
  name: personName,
  day: dailyReports.day,
  did: dailyReports.did,
  next: dailyReports.next,
  blocked: dailyReports.blocked,
  unblockedAt: dailyReports.unblockedAt,
};

/** Reports this person may read: their own, and everyone's if they run the workspace. */
const readable = (tx: Db, member: Member, ...only: Parameters<typeof and>) =>
  tx
    .select(columns)
    .from(dailyReports)
    .innerJoin(profiles, eq(profiles.id, dailyReports.userId))
    .where(
      and(
        eq(dailyReports.workspaceId, member.workspaceId),
        member.canManage ? undefined : eq(dailyReports.userId, member.userId),
        ...only,
      ),
    );

type Read = Awaited<ReturnType<typeof readable>>[number];

const told = ({ unblockedAt, ...row }: Read): DailyReport => ({ ...row, sorted: unblockedAt !== null });

/** How many days before the one shown are listed under it. */
const EARLIER_DAYS = 14;

/** One day: what I wrote, what the others wrote, who hasn't, and the days before it. */
export async function dayOfReports(tx: Db, member: Member, day: string) {
  const written = (await readable(tx, member, eq(dailyReports.day, day)).orderBy(asc(personName))).map(told);
  const earlier = await readable(
    tx,
    member,
    lt(dailyReports.day, day),
    gte(dailyReports.day, addDays(day, -EARLIER_DAYS)),
  ).orderBy(desc(dailyReports.day), asc(personName));
  const others = written.filter((report) => report.userId !== member.userId);
  return {
    mine: written.find((report) => report.userId === member.userId) ?? null,
    // Whoever is stuck comes first.
    others: others.sort((a, b) => Number(isStuck(b)) - Number(isStuck(a))),
    missing: member.canManage ? await notWritten(tx, member, written) : [],
    earlier: earlier.map(told),
  };
}

export const isStuck = ({ blocked, sorted }: DailyReport): boolean => blocked !== "" && !sorted;

async function notWritten(tx: Db, member: Member, written: DailyReport[]): Promise<string[]> {
  const team = await tx
    .select({ userId: memberships.userId, name: personName })
    .from(memberships)
    .innerJoin(profiles, eq(profiles.id, memberships.userId))
    .where(and(eq(memberships.workspaceId, member.workspaceId), ne(memberships.userId, member.userId)))
    .orderBy(asc(personName));
  return team.filter(({ userId }) => !written.some((report) => report.userId === userId)).map(({ name }) => name);
}

/** What still blocks anyone, from any day, whoever has waited longest first. */
export async function openBlockers(tx: Db, member: Member): Promise<DailyReport[]> {
  const rows = await readable(tx, member, ne(dailyReports.blocked, ""), isNull(dailyReports.unblockedAt)).orderBy(
    asc(dailyReports.day),
    asc(personName),
  );
  return rows.map(told);
}

/** Keeps the person's own report of a day. Saying something new is in the way opens the blocker again. */
export async function saveReport(tx: Db, member: Member, { day, ...said }: ReportInput): Promise<void> {
  if (day > localDate(now(), member.timezone)) {
    throw new Refusal("That day hasn't come yet. Choose today or an earlier day.");
  }
  const mine = and(
    eq(dailyReports.workspaceId, member.workspaceId),
    eq(dailyReports.userId, member.userId),
    eq(dailyReports.day, day),
  );
  const [before] = await tx.select().from(dailyReports).where(mine);
  const unblockedAt = before?.blocked === said.blocked ? before.unblockedAt : null;
  const values = { ...said, unblockedAt, updatedAt: now() };
  await tx
    .insert(dailyReports)
    .values({ workspaceId: member.workspaceId, userId: member.userId, day, ...values })
    .onConflictDoUpdate({ target: [dailyReports.workspaceId, dailyReports.userId, dailyReports.day], set: values });
}

/** Marks a blocker as sorted, or as still in the way. */
export async function sortBlocker(
  tx: Db,
  member: Member,
  { userId, day, sorted }: { userId: string; day: string; sorted: boolean },
): Promise<void> {
  if (!member.canManage && userId !== member.userId) {
    throw new Refusal("Only an owner or a manager can mark someone else's blocker as sorted.");
  }
  const changed = await tx
    .update(dailyReports)
    .set({ unblockedAt: sorted ? now() : null })
    .where(
      and(
        eq(dailyReports.workspaceId, member.workspaceId),
        eq(dailyReports.userId, userId),
        eq(dailyReports.day, day),
        ne(dailyReports.blocked, ""),
      ),
    )
    .returning({ day: dailyReports.day });
  if (!changed.length) throw new Refusal("That blocker isn't there any more. Reload the page.");
}

/** The person's own logged time of a day, in words, as a start for the report. Empty when there is none. */
export async function dayInWords(tx: Db, member: Member, day: string): Promise<string> {
  const entries = await tx
    .select({
      project: projects.name,
      client: clients.name,
      projectId: projects.id,
      note: timeEntries.note,
      minutes: timeEntries.minutes,
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .where(
      and(
        eq(timeEntries.workspaceId, member.workspaceId),
        eq(timeEntries.userId, member.userId),
        eq(timeEntries.workDate, day),
        isNotNull(timeEntries.minutes),
      ),
    )
    .orderBy(asc(timeEntries.startedAt), asc(timeEntries.createdAt));
  return [...Map.groupBy(entries, (entry) => entry.projectId).values()]
    .map((same) => {
      const minutes = same.reduce((sum, entry) => sum + (entry.minutes ?? 0), 0);
      const notes = [...new Set(same.map((entry) => entry.note).filter(Boolean))].join(". ");
      const what = `${same[0]?.client}, ${same[0]?.project}, ${formatMinutes(minutes)}`;
      return notes ? `${what}: ${notes}.` : `${what}.`;
    })
    .join("\n")
    .slice(0, 4000);
}

/** The reports of a chosen time, for a file. */
export async function dailySheet(tx: Db, member: Member, span: Span): Promise<Sheet> {
  const rows = await readable(tx, member, gte(dailyReports.day, span.from), lte(dailyReports.day, span.to)).orderBy(
    desc(dailyReports.day),
    asc(personName),
  );
  return {
    title: `Daily reports ${saySpan(span)}`,
    about: [],
    days: [span.from, span.to],
    currency: member.currency,
    groups: [],
    columns: [
      { name: "Day", kind: "date" },
      { name: "Person", kind: "text" },
      { name: "Did", kind: "text" },
      { name: "Next", kind: "text" },
      { name: "Blocked by", kind: "text" },
      { name: "Sorted", kind: "text" },
    ],
    sections: [
      {
        group: [],
        rows: rows.map(({ userId, name, day, did, next, blocked, unblockedAt }) => ({
          key: `${userId} ${day}`,
          cells: [day, name, did, next, blocked, blocked ? (unblockedAt ? "Yes" : "No") : ""],
        })),
      },
    ],
  };
}
