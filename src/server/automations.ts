import "server-only";
import { and, asc, eq, gte, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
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
        inArray(automationRuns.outcome, ["done", "nothing_to_do"]),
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

/** Resolves to "nothing_to_do" when somebody or something else had already done it. */
type Perform = (tx: Db, subject: Subject) => Promise<void | "nothing_to_do">;
type Run = Pick<typeof automationRuns.$inferInsert, "workspaceId" | "automationId" | "subjectKey" | "ranAt">;

function reasonFor(error: unknown): string {
  // A database error's own message holds the query and what was in it.
  const plain = error instanceof Error && !error.cause ? error.message : "Something went wrong.";
  return (messageFrom(error) ?? plain).slice(0, LONGEST_REASON);
}

/**
 * Claims the subject, then performs. A failure takes back the claim along with whatever `perform`
 * wrote, so it is tried again. False when it failed; null when it was already done.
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
      if ((await perform(attempt, subject)) !== "nothing_to_do") return true;
      const [{ id } = { id: "" }] = claimed;
      await attempt.update(automationRuns).set({ outcome: "nothing_to_do" }).where(eq(automationRuns.id, id));
      return null;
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

export function refuseUnlessManager(member: Member) {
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
  and(eq(automations.id, id), eq(automations.workspaceId, member.workspaceId), isNull(automations.removedAt));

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

/**
 * Takes an automation off the list for good. What it did stays on record, with the rule it did it by, so
 * one that has done something is only marked. One that never did anything is really gone.
 */
export async function removeAutomation(tx: Db, member: Member, id: string, now: Date): Promise<void> {
  refuseUnlessManager(member);
  // Held, so a run that is under way finishes first and is counted.
  const [held] = await tx.select({ id: automations.id }).from(automations).where(mine(member, id)).for("update");
  if (!held) throw new Refusal(GONE);
  const ran = await tx.$count(
    automationRuns,
    and(eq(automationRuns.automationId, id), eq(automationRuns.trial, false)),
  );
  if (ran) await tx.update(automations).set({ enabled: false, removedAt: now }).where(eq(automations.id, id));
  else await tx.delete(automations).where(eq(automations.id, id));
}

export async function switchAllOff(tx: Db, member: Member): Promise<void> {
  refuseUnlessManager(member);
  await tx.update(automations).set({ enabled: false }).where(eq(automations.workspaceId, member.workspaceId));
}
