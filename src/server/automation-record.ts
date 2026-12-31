import "server-only";
import { and, asc, desc, eq, gte, inArray, lt, ne, or } from "drizzle-orm";
import type { Db } from "@/db/client";
import { automationRuns, automations, clients, invoiceTotals, profiles, projects, timeEntries } from "@/db/schema";
import { ruleOf } from "@/domain/rules";
import { addDays, instantAt, localDate } from "@/domain/time";
import { refuseUnlessManager, tryOut } from "./automations";
import type { Member } from "./member";

/** `about` is the invoice number or the project's name, when a name alone doesn't say which. */
type Named = { who: string; about: string | null };

/** One thing a rule did or would do. `named` is null when what it was about has been deleted. */
export type Chore = { action: string; kind: string; named: Named | null };

export type PastRun = Chore & {
  id: string;
  /** "done", "nothing_to_do" (another rule already had), "failed" or "over_limit". */
  outcome: string;
  reason: string;
  /** The person's own day. */
  date: string;
};

export type AutomationRow = NonNullable<ReturnType<typeof ruleOf>> & {
  id: string;
  enabled: boolean;
  dailyLimit: number;
  /** Deleted, and kept for the record of what it did. */
  removed: boolean;
  /** The newest first. */
  runs: PastRun[];
};

const RUNS_SHOWN = 20;

/** Who and what each subject key is about, looked up by the ids in the keys. */
async function choresFor(tx: Db, workspaceId: string, keys: string[]): Promise<(key: string) => Chore> {
  const ids = (wanted: string) =>
    keys.map((key) => key.split(":")).flatMap(([kind, id]) => (kind === wanted ? [id!] : []));
  const invoices = await tx
    .select({ id: invoiceTotals.invoiceId, who: clients.name, about: invoiceTotals.number })
    .from(invoiceTotals)
    .innerJoin(clients, eq(clients.id, invoiceTotals.clientId))
    .where(and(eq(invoiceTotals.workspaceId, workspaceId), inArray(invoiceTotals.invoiceId, ids("invoice"))));
  const budgets = await tx
    .select({ id: projects.id, who: clients.name, about: projects.name })
    .from(projects)
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .where(and(eq(projects.workspaceId, workspaceId), inArray(projects.id, ids("project"))));
  const billed = await tx
    .select({ id: clients.id, who: clients.name })
    .from(clients)
    .where(and(eq(clients.workspaceId, workspaceId), inArray(clients.id, ids("client"))));
  const timers = await tx
    .select({ id: timeEntries.id, name: profiles.name, email: profiles.email, about: projects.name })
    .from(timeEntries)
    .innerJoin(profiles, eq(profiles.id, timeEntries.userId))
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .where(and(eq(timeEntries.workspaceId, workspaceId), inArray(timeEntries.id, ids("timer"))));
  const names = new Map<string, Named>([
    ...invoices.map(({ id, who, about }) => [id!, { who, about }] as const),
    ...budgets.map(({ id, who, about }) => [id, { who, about }] as const),
    ...billed.map(({ id, who }) => [id, { who, about: null }] as const),
    ...timers.map(({ id, name, email, about }) => [id, { who: name || email, about }] as const),
  ]);
  return (key) => {
    const parts = key.split(":");
    return { action: parts.at(-1)!, kind: parts[0]!, named: names.get(parts[1]!) ?? null };
  };
}

/** The last runs of one automation. What waits over the limit night after night is listed once. */
function lastRuns(tx: Db, workspaceId: string, automationId: string) {
  const ofThis = and(
    eq(automationRuns.workspaceId, workspaceId),
    eq(automationRuns.automationId, automationId),
    eq(automationRuns.trial, false),
  );
  const latestHeldBack = tx
    .selectDistinctOn([automationRuns.subjectKey], { id: automationRuns.id })
    .from(automationRuns)
    .where(and(ofThis, eq(automationRuns.outcome, "over_limit")))
    .orderBy(automationRuns.subjectKey, desc(automationRuns.ranAt));
  return (
    tx
      .select()
      .from(automationRuns)
      .where(and(ofThis, or(ne(automationRuns.outcome, "over_limit"), inArray(automationRuns.id, latestHeldBack))))
      // One night's runs share a time. Ordering by outcome too puts what was done first.
      .orderBy(desc(automationRuns.ranAt), asc(automationRuns.outcome), asc(automationRuns.subjectKey))
      .limit(RUNS_SHOWN)
  );
}

async function doneInMonthOf(tx: Db, member: Member, now: Date): Promise<number> {
  const start = `${localDate(now, member.timezone).slice(0, 7)}-01`;
  const next = `${addDays(start, 31).slice(0, 7)}-01`;
  return tx.$count(
    automationRuns,
    and(
      eq(automationRuns.workspaceId, member.workspaceId),
      eq(automationRuns.outcome, "done"),
      eq(automationRuns.trial, false),
      gte(automationRuns.ranAt, instantAt(start, 0, member.timezone)),
      lt(automationRuns.ranAt, instantAt(next, 0, member.timezone)),
    ),
  );
}

export async function listAutomations(
  tx: Db,
  member: Member,
  now: Date,
): Promise<{ rules: AutomationRow[]; doneThisMonth: number }> {
  refuseUnlessManager(member);
  const stored = await tx
    .select()
    .from(automations)
    .where(eq(automations.workspaceId, member.workspaceId))
    .orderBy(asc(automations.createdAt), asc(automations.id));
  const found = [];
  for (const automation of stored) {
    // A rule that isn't one of the choices never runs, and has no sentence to show.
    const rule = ruleOf(automation);
    if (rule) found.push({ automation, rule, runs: await lastRuns(tx, member.workspaceId, automation.id) });
  }
  const keys = found.flatMap(({ runs }) => runs.map((run) => run.subjectKey));
  const choreOf = await choresFor(tx, member.workspaceId, keys);
  const rules = found.map(({ automation: { id, enabled, dailyLimit, removedAt }, rule, runs }) => ({
    ...rule,
    id,
    enabled,
    dailyLimit,
    removed: removedAt !== null,
    runs: runs.map(({ id, outcome, detail, ranAt, subjectKey }) => ({
      ...choreOf(subjectKey),
      id,
      outcome,
      reason: detail,
      date: localDate(ranAt, member.timezone),
    })),
  }));
  return { rules, doneThisMonth: await doneInMonthOf(tx, member, now) };
}

export function choresHeadline(rules: { enabled: boolean }[], doneThisMonth: number): string {
  if (doneThisMonth) return `${doneThisMonth} ${doneThisMonth === 1 ? "chore" : "chores"} done for you this month.`;
  if (!rules.length) return "Nothing runs by itself yet.";
  return rules.some((rule) => rule.enabled)
    ? "No chores done for you yet this month."
    : "Every automation is switched off.";
}

/** `tryOut` in names: what would be done now, and how many the daily limit would hold back. */
export async function preview(
  tx: Db,
  member: Member,
  automation: Parameters<typeof tryOut>[2],
  now: Date,
): Promise<{ act: Chore[]; overLimit: number }> {
  const { act, overLimit } = await tryOut(tx, member, automation, now);
  const keys = act.map((subject) => subject.key);
  const choreOf = await choresFor(tx, member.workspaceId, keys);
  return { act: keys.map(choreOf), overLimit: overLimit.length };
}
