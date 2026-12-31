import "server-only";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import {
  automationRuns,
  automations,
  clients,
  invoiceTotals,
  profiles,
  projects,
  timeEntries,
  workspaces,
} from "@/db/schema";
import { formatMoney } from "@/domain/money";
import { ruleOf, RULES, type StoredRule, type Trigger } from "@/domain/rules";
import { addDays, daysBetween, formatMinutes, instantAt, localDate } from "@/domain/time";
import { messageFrom, Refusal } from "./action";
import type { Member } from "./member";
import { unbilledByClient } from "./unbilled";

type Automation = typeof automations.$inferSelect;

/** One thing a rule found. The key is what makes it happen only once. */
type Subject = { key: string; label: string } & (
  | { invoiceId: string; clientId: string }
  | { projectId: string; clientId: string }
  | { clientId: string }
  | { entryId: string; userId: string }
);

const NOT_OFFERED = "That rule isn't one of the choices. Choose again.";
const GONE = "That automation isn't there any more. Reload the page.";
const LONGEST_REASON = 200;

function checkedRule(stored: StoredRule) {
  const rule = ruleOf(stored);
  if (!rule) throw new Refusal(NOT_OFFERED);
  return rule;
}

type Search = { workspaceId: string; currency: string; timezone: string; atLeast: number; now: Date };

async function overdueInvoices(tx: Db, { workspaceId, timezone, atLeast, now }: Search): Promise<Subject[]> {
  const today = localDate(now, timezone);
  const rows = await tx
    .select({
      invoiceId: invoiceTotals.invoiceId,
      number: invoiceTotals.number,
      dueDate: invoiceTotals.dueDate,
      balanceCents: invoiceTotals.balanceCents,
      currency: invoiceTotals.currency,
      clientId: clients.id,
      clientName: clients.name,
    })
    .from(invoiceTotals)
    .innerJoin(clients, eq(clients.id, invoiceTotals.clientId))
    .where(
      and(
        eq(invoiceTotals.workspaceId, workspaceId),
        eq(invoiceTotals.kind, "invoice"),
        // Not the view's "overdue", which goes by the database's clock and not by `now`.
        inArray(invoiceTotals.status, ["sent", "overdue"]),
      ),
    )
    .orderBy(asc(invoiceTotals.dueDate), asc(invoiceTotals.number));
  return rows.flatMap(({ invoiceId, number, dueDate, balanceCents, currency, clientId, clientName }) => {
    const days = daysBetween(dueDate, today);
    if (days < atLeast) return [];
    const owed = formatMoney(balanceCents, currency);
    const label = `${number} for ${clientName}, ${owed} due, ${days} ${days === 1 ? "day" : "days"} late`;
    return [{ key: `invoice:${invoiceId}:${atLeast}`, label, invoiceId, clientId }];
  });
}

async function projectsNearBudget(tx: Db, { workspaceId, atLeast }: Search): Promise<Subject[]> {
  const rows = await tx
    .select({
      projectId: projects.id,
      projectName: projects.name,
      budgetMinutes: projects.budgetMinutes,
      clientId: clients.id,
      clientName: clients.name,
      minutes: sql<number>`sum(${timeEntries.minutes})`.mapWith(Number),
    })
    .from(projects)
    .innerJoin(clients, eq(clients.id, projects.clientId))
    .innerJoin(timeEntries, eq(timeEntries.projectId, projects.id))
    .where(
      and(
        eq(projects.workspaceId, workspaceId),
        isNull(projects.archivedAt),
        isNotNull(projects.budgetMinutes),
        isNotNull(timeEntries.minutes),
      ),
    )
    .groupBy(projects.id, clients.id)
    .orderBy(asc(clients.name), asc(projects.name));
  return rows
    .filter((row) => row.minutes * 100 >= atLeast * row.budgetMinutes!)
    .map(({ projectId, projectName, budgetMinutes, clientId, clientName, minutes }) => ({
      key: `project:${projectId}:${atLeast}`,
      label: `${projectName} for ${clientName}, ${formatMinutes(minutes)} of ${formatMinutes(budgetMinutes!)} hours used`,
      projectId,
      clientId,
    }));
}

/** The month is in the key, so a client who is billed and fills up again is found again. */
async function clientsToBill(tx: Db, { workspaceId, currency, timezone, atLeast, now }: Search): Promise<Subject[]> {
  const month = localDate(now, timezone).slice(0, 7);
  const unbilled = await unbilledByClient(tx, workspaceId);
  return unbilled
    .filter(({ cents }) => cents >= atLeast)
    .map(({ clientId, clientName, cents }) => ({
      key: `client:${clientId}:${atLeast}:${month}`,
      label: `${clientName}, ${formatMoney(cents, currency)} not yet billed`,
      clientId,
    }));
}

async function longTimers(tx: Db, { workspaceId, atLeast, now }: Search): Promise<Subject[]> {
  const rows = await tx
    .select({
      entryId: timeEntries.id,
      startedAt: timeEntries.startedAt,
      userId: profiles.id,
      name: profiles.name,
      email: profiles.email,
      projectName: projects.name,
    })
    .from(timeEntries)
    .innerJoin(profiles, eq(profiles.id, timeEntries.userId))
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .where(and(eq(timeEntries.workspaceId, workspaceId), isNull(timeEntries.minutes)))
    .orderBy(asc(timeEntries.startedAt), asc(timeEntries.id));
  return rows.flatMap(({ entryId, startedAt, userId, name, email, projectName }) => {
    const minutes = Math.floor((now.getTime() - startedAt!.getTime()) / 60_000);
    if (minutes < atLeast * 60) return [];
    const label = `${name || email}'s timer on ${projectName}, running ${formatMinutes(minutes)}`;
    return [{ key: `timer:${entryId}:${atLeast}`, label, entryId, userId }];
  });
}

const FINDERS: Record<Trigger, (tx: Db, search: Search) => Promise<Subject[]>> = {
  "invoice.overdue": overdueInvoices,
  "project.budget": projectsNearBudget,
  "client.unbilled": clientsToBill,
  "timer.running": longTimers,
};

async function workspaceOf(tx: Db, workspaceId: string) {
  const [workspace] = await tx
    .select({ currency: workspaces.currency, timezone: workspaces.timezone })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  if (!workspace) throw new Error("No such workspace");
  return workspace;
}

/** What matches the rule right now, whether or not it was acted on before. */
export async function subjectsOf(tx: Db, workspaceId: string, automation: StoredRule, now: Date): Promise<Subject[]> {
  const { trigger, action, atLeast } = checkedRule(automation);
  const workspace = await workspaceOf(tx, workspaceId);
  const found = await FINDERS[trigger](tx, { ...workspace, workspaceId, atLeast, now });
  // With the action in the key, a rule changed from telling you to emailing the client starts afresh.
  return found.map((subject) => ({ ...subject, key: `${subject.key}:${action}` }));
}

async function doneKeys(tx: Db, workspaceId: string, automationId: string, subjects: Subject[]) {
  if (!subjects.length) return new Set<string>();
  const rows = await tx
    .select({ key: automationRuns.subjectKey })
    .from(automationRuns)
    .where(
      and(
        eq(automationRuns.workspaceId, workspaceId),
        eq(automationRuns.automationId, automationId),
        eq(automationRuns.outcome, "done"),
        eq(automationRuns.trial, false),
        inArray(
          automationRuns.subjectKey,
          subjects.map((subject) => subject.key),
        ),
      ),
    );
  return new Set(rows.map((row) => row.key));
}

/** How many more this automation may act on before the workspace's day is over. */
async function leftToday(
  tx: Db,
  automation: { id?: string; workspaceId: string; dailyLimit: number },
  now: Date,
): Promise<number> {
  if (!automation.id) return automation.dailyLimit;
  const { timezone } = await workspaceOf(tx, automation.workspaceId);
  const today = localDate(now, timezone);
  const done = await tx.$count(
    automationRuns,
    and(
      eq(automationRuns.workspaceId, automation.workspaceId),
      eq(automationRuns.automationId, automation.id),
      eq(automationRuns.outcome, "done"),
      eq(automationRuns.trial, false),
      gte(automationRuns.ranAt, instantAt(today, 0, timezone)),
      lt(automationRuns.ranAt, instantAt(addDays(today, 1), 0, timezone)),
    ),
  );
  return Math.max(0, automation.dailyLimit - done);
}

/** The subjects not done yet, and how many of them today's limit still allows. */
async function waiting(
  tx: Db,
  automation: { id?: string; workspaceId: string; dailyLimit: number },
  subjects: Subject[],
  now: Date,
) {
  const done = automation.id ? await doneKeys(tx, automation.workspaceId, automation.id, subjects) : new Set<string>();
  return { fresh: subjects.filter(({ key }) => !done.has(key)), left: await leftToday(tx, automation, now) };
}

type Perform = (tx: Db, subject: Subject) => Promise<void>;
type Run = Pick<typeof automationRuns.$inferInsert, "workspaceId" | "automationId" | "subjectKey" | "ranAt">;

function reasonFor(error: unknown): string {
  // A database error's own message holds the query and what was in it.
  const plain = error instanceof Error && !error.cause ? error.message : "Something went wrong.";
  return (messageFrom(error) ?? plain).slice(0, LONGEST_REASON);
}

/**
 * Claims the subject, then performs. A failure takes back the claim along with whatever `perform`
 * wrote, so it is tried again. False when it failed; null when another run had claimed it.
 */
async function actOnce(tx: Db, run: Run, subject: Subject, perform: Perform): Promise<boolean | null> {
  try {
    return await tx.transaction(async (attempt) => {
      const claimed = await attempt
        .insert(automationRuns)
        .values({ ...run, outcome: "done" })
        .onConflictDoNothing()
        .returning({ id: automationRuns.id });
      if (!claimed.length) return null;
      await perform(attempt, subject);
      return true;
    });
  } catch (error) {
    const reason = reasonFor(error);
    // Never the error itself: a failed query carries its values, such as a client's email address.
    const { cause, stack } = error as { cause?: { code?: string }; stack?: string };
    const where = stack
      ?.split("\n")
      .filter((line) => line.startsWith("    at "))
      .slice(0, 5);
    console.error("Automation failed", run.automationId, run.subjectKey, cause?.code ?? reason, where);
    await tx.insert(automationRuns).values({ ...run, outcome: "failed", detail: reason });
    return false;
  }
}

/** Performs on each subject not done before, up to the daily limit, and writes down what happened. */
export async function fire(
  tx: Db,
  automation: Automation,
  subjects: Subject[],
  perform: Perform,
  now: Date,
): Promise<void> {
  // Two runs of one automation take turns, so they can't both spend what is left of the limit.
  await tx.select({ id: automations.id }).from(automations).where(eq(automations.id, automation.id)).for("update");
  const { fresh, left } = await waiting(tx, automation, subjects, now);
  let room = left;
  for (const subject of fresh) {
    const run = {
      workspaceId: automation.workspaceId,
      automationId: automation.id,
      subjectKey: subject.key,
      ranAt: now,
    };
    if (room <= 0) await tx.insert(automationRuns).values({ ...run, outcome: "over_limit" });
    else if (await actOnce(tx, run, subject, perform)) room--;
  }
}

export type AutomationInput = StoredRule & {
  /** Null for a new one. */
  id: string | null;
  name: string;
  dailyLimit: number;
};

function refuseUnlessManager(member: Member) {
  if (!member.canManage) throw new Refusal("Only an owner or a manager can change automations.");
}

/** What firing this rule now would act on, and what the daily limit would hold back. Changes nothing. */
export async function tryOut(
  tx: Db,
  member: Member,
  automation: StoredRule & { id?: string | null; dailyLimit: number },
  now: Date,
): Promise<{ act: Subject[]; overLimit: Subject[] }> {
  refuseUnlessManager(member);
  const subjects = await subjectsOf(tx, member.workspaceId, automation, now);
  const { id, dailyLimit } = automation;
  const saved = { id: id ?? undefined, workspaceId: member.workspaceId, dailyLimit };
  const { fresh, left } = await waiting(tx, saved, subjects, now);
  return { act: fresh.slice(0, left), overLimit: fresh.slice(left) };
}

const mine = (member: Member, id: string) =>
  and(eq(automations.id, id), eq(automations.workspaceId, member.workspaceId));

function checkedValues(input: AutomationInput) {
  const { trigger, action, atLeast } = checkedRule(input);
  const name = input.name.trim();
  if (!name || name.length > 120) throw new Refusal("Give the rule a name of 120 characters or fewer.");
  const { dailyLimit } = input;
  if (!Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 500) {
    throw new Refusal("Choose a daily limit from 1 to 500.");
  }
  const conditions = [{ field: RULES[trigger].field, is: "at_least", value: atLeast }];
  return { name, trigger, action, conditions, dailyLimit };
}

/** Adds an automation, switched off, or changes one and leaves its switch alone. Returns its id. */
export async function saveAutomation(tx: Db, member: Member, input: AutomationInput): Promise<string> {
  refuseUnlessManager(member);
  const values = checkedValues(input);
  const [saved] = input.id
    ? await tx.update(automations).set(values).where(mine(member, input.id)).returning({ id: automations.id })
    : await tx
        .insert(automations)
        .values({ ...values, workspaceId: member.workspaceId })
        .returning({ id: automations.id });
  if (!saved) throw new Refusal(GONE);
  return saved.id;
}

export async function setEnabled(tx: Db, member: Member, id: string, enabled: boolean): Promise<void> {
  refuseUnlessManager(member);
  const changed = await tx.update(automations).set({ enabled }).where(mine(member, id)).returning();
  if (!changed.length) throw new Refusal(GONE);
}

/** Removes an automation, and with it the record of what it did. */
export async function removeAutomation(tx: Db, member: Member, id: string): Promise<void> {
  refuseUnlessManager(member);
  const removed = await tx.delete(automations).where(mine(member, id)).returning();
  if (!removed.length) throw new Refusal(GONE);
}

export async function switchAllOff(tx: Db, member: Member): Promise<void> {
  refuseUnlessManager(member);
  await tx.update(automations).set({ enabled: false }).where(eq(automations.workspaceId, member.workspaceId));
}

/** `about` is the invoice number or the project's name, when a name alone doesn't say which. */
type Named = { who: string; about: string | null };

/** One thing a rule did or would do. `named` is null when what it was about has been deleted. */
export type Chore = { action: string; kind: string; named: Named | null };

export type PastRun = Chore & {
  id: string;
  /** "done", "failed" or "over_limit". */
  outcome: string;
  reason: string;
  /** The person's own day. */
  date: string;
};

export type AutomationRow = NonNullable<ReturnType<typeof ruleOf>> & {
  id: string;
  enabled: boolean;
  dailyLimit: number;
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
  const rules = found.map(({ automation: { id, enabled, dailyLimit }, rule, runs }) => ({
    ...rule,
    id,
    enabled,
    dailyLimit,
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
