import "server-only";
import { and, asc, count, eq, isNull, max, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { billedTime, profiles, projects, tasks, timeEntries } from "@/db/schema";
import { Refusal } from "./action";
import { worth } from "./budgets";
import { now } from "./clock";
import type { Member } from "./member";
import { nameOf } from "./teammates";

const GONE = "That task isn't there any more. Reload the page.";

export type TaskRow = {
  id: string;
  name: string;
  estimateMinutes: number | null;
  /** A member's counts only their own time. */
  minutes: number;
  /** Null for a member. */
  cents: number | null;
  assignedTo: string | null;
  /** Empty when nobody is on it. */
  who: string;
  doneAt: Date | null;
  /** Whether the person asking may finish it. */
  canFinish: boolean;
};

export async function tasksOf(tx: Db, member: Member, projectId: string): Promise<TaskRow[]> {
  const rows = await tx
    .select({
      id: tasks.id,
      name: tasks.name,
      estimateMinutes: tasks.estimateMinutes,
      assignedTo: tasks.assignedTo,
      who: nameOf,
      doneAt: tasks.doneAt,
      minutes: sql<number>`coalesce(sum(${timeEntries.minutes}), 0)`.mapWith(Number),
      cents: sql<number>`coalesce(sum(${worth}) filter (where ${timeEntries.billable}), 0)`.mapWith(Number),
    })
    .from(tasks)
    .leftJoin(profiles, eq(profiles.id, tasks.assignedTo))
    .leftJoin(timeEntries, eq(timeEntries.taskId, tasks.id))
    .where(and(eq(tasks.projectId, projectId), eq(tasks.workspaceId, member.workspaceId)))
    .groupBy(tasks.id, profiles.id)
    .orderBy(asc(tasks.position), asc(tasks.createdAt), asc(tasks.id));
  return rows.map((row) => ({
    ...row,
    who: row.assignedTo ? row.who : "",
    cents: member.canManage ? row.cents : null,
    canFinish: member.canManage || row.assignedTo === member.userId,
  }));
}

/** "4:15", "4.25" or "4" as minutes. */
function minutesFrom(text: string): number | null {
  const clock = /^(\d{1,4}):([0-5]\d)$/.exec(text);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  return /^\d{1,4}(\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 60) : null;
}

export const taskForm = z.object({
  id: z.uuid().nullable(),
  projectId: z.uuid(),
  name: z.string().trim().min(1, "Say what the task is.").max(200, "That name is too long."),
  estimate: z
    .string()
    .trim()
    .transform((text, context) => {
      if (!text) return null;
      const minutes = minutesFrom(text);
      if (minutes) return minutes;
      context.addIssue({ code: "custom", message: "Enter the estimate as hours, such as 4, 2.5 or 2:30." });
      return z.NEVER;
    }),
  assignedTo: z.union([z.literal(""), z.uuid()]).transform((id) => id || null),
});

export type TaskInput = z.output<typeof taskForm>;

function refuseUnlessManager(member: Member) {
  if (!member.canManage) throw new Refusal("Only an owner or a manager can change what the tasks are.");
}

const mine = (member: Member, id: string) => and(eq(tasks.id, id), eq(tasks.workspaceId, member.workspaceId));

/** Adds a task at the end, or changes one. */
export async function saveTask(tx: Db, member: Member, input: TaskInput): Promise<string> {
  refuseUnlessManager(member);
  await refuseSameName(tx, input);
  const { id, projectId, name, estimate: estimateMinutes, assignedTo } = input;
  const details = { name, estimateMinutes, assignedTo };
  if (id) {
    const changed = await tx
      .update(tasks)
      .set(details)
      .where(and(mine(member, id), eq(tasks.projectId, projectId)))
      .returning({ id: tasks.id });
    if (!changed.length) throw new Refusal(GONE);
    return id;
  }
  const [last] = await tx
    .select({ position: max(tasks.position) })
    .from(tasks)
    .where(eq(tasks.projectId, projectId));
  const [added] = await tx
    .insert(tasks)
    .values({ workspaceId: member.workspaceId, projectId, position: (last?.position ?? -1) + 1, ...details })
    .returning({ id: tasks.id });
  if (!added) throw new Error("The task was not saved");
  return added.id;
}

async function refuseSameName(tx: Db, { id, projectId, name }: TaskInput) {
  const [other] = await tx
    .select({ name: tasks.name })
    .from(tasks)
    .where(
      and(
        eq(tasks.projectId, projectId),
        sql`lower(${tasks.name}) = lower(${name})`,
        id ? ne(tasks.id, id) : undefined,
      ),
    )
    .limit(1);
  if (other) throw new Refusal(`This project already has a task called ${other.name}.`);
}

/** Finishes a task, or opens it again. Whoever is on it can, and so can an owner or a manager. */
export async function finishTask(tx: Db, member: Member, id: string, done: boolean): Promise<void> {
  const changed = await tx
    .update(tasks)
    .set({ doneAt: done ? now() : null })
    .where(mine(member, id))
    .returning({ id: tasks.id });
  if (!changed.length) throw new Refusal("Only whoever is on a task, an owner or a manager can finish it.");
}

/** Moves a task one place up or down, and leaves every task with a place of its own. */
export async function moveTask(tx: Db, member: Member, id: string, by: -1 | 1): Promise<void> {
  refuseUnlessManager(member);
  const [task] = await tx.select({ projectId: tasks.projectId }).from(tasks).where(mine(member, id));
  if (!task) throw new Refusal(GONE);
  await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, task.projectId)).for("update");
  const rows = await tx
    .select({ id: tasks.id, position: tasks.position })
    .from(tasks)
    .where(eq(tasks.projectId, task.projectId))
    .orderBy(asc(tasks.position), asc(tasks.createdAt), asc(tasks.id));
  const from = rows.findIndex((row) => row.id === id);
  const [moved] = rows.splice(from, 1);
  if (!moved) throw new Refusal(GONE);
  rows.splice(Math.max(0, from + by), 0, moved);
  for (const [position, row] of rows.entries()) {
    if (row.position !== position) await tx.update(tasks).set({ position }).where(eq(tasks.id, row.id));
  }
}

/** Takes a task away. Its time stays on the project, unless some was billed: then the task stays with it. */
export async function deleteTask(tx: Db, member: Member, id: string): Promise<void> {
  refuseUnlessManager(member);
  const [billed] = await tx
    .select({ entries: count() })
    .from(timeEntries)
    .innerJoin(billedTime, and(eq(billedTime.timeEntryId, timeEntries.id), isNull(billedTime.releasedAt)))
    .where(eq(timeEntries.taskId, id));
  if (billed?.entries) throw new Refusal("Some of this task's time is on an invoice, so it stays. Finish it instead.");
  await tx
    .update(timeEntries)
    .set({ taskId: null })
    .where(and(eq(timeEntries.taskId, id), eq(timeEntries.workspaceId, member.workspaceId)));
  const gone = await tx.delete(tasks).where(mine(member, id)).returning({ id: tasks.id });
  if (!gone.length) throw new Refusal(GONE);
}
