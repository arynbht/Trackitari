import { and, asc, eq, max, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "./db";
import { tasks, timeEntries } from "./schema";
import { Refusal } from "./refusal";
import { entryCents } from "./unbilled";

const GONE = "That task isn't there any more.";

export type TaskRow = {
  id: string;
  name: string;
  estimateMinutes: number | null;
  minutes: number;
  cents: number;
  doneAt: Date | null;
};

export async function tasksOf(tx: Tx, projectId: string): Promise<TaskRow[]> {
  return tx
    .select({
      id: tasks.id,
      name: tasks.name,
      estimateMinutes: tasks.estimateMinutes,
      doneAt: tasks.doneAt,
      minutes: sql<number>`coalesce(sum(${timeEntries.minutes}), 0)`,
      cents: sql<number>`coalesce(sum(${entryCents}) filter (where ${timeEntries.billable}), 0)`,
    })
    .from(tasks)
    .leftJoin(timeEntries, eq(timeEntries.taskId, tasks.id))
    .where(eq(tasks.projectId, projectId))
    .groupBy(tasks.id)
    .orderBy(asc(tasks.position), asc(tasks.createdAt), asc(tasks.id));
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
});

export type TaskInput = z.output<typeof taskForm>;

/** Adds a task at the end, or changes one. */
export async function saveTask(tx: Tx, input: TaskInput): Promise<string> {
  await refuseSameName(tx, input);
  const { id, projectId, name, estimate: estimateMinutes } = input;
  const details = { name, estimateMinutes };
  if (id) {
    const changed = await tx
      .update(tasks)
      .set(details)
      .where(and(eq(tasks.id, id), eq(tasks.projectId, projectId)))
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
    .values({ projectId, position: (last?.position ?? -1) + 1, ...details })
    .returning({ id: tasks.id });
  if (!added) throw new Error("The task was not saved");
  return added.id;
}

async function refuseSameName(tx: Tx, { id, projectId, name }: TaskInput) {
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

/** Finishes a task, or opens it again. */
export async function finishTask(tx: Tx, id: string, done: boolean, now: Date): Promise<void> {
  const changed = await tx
    .update(tasks)
    .set({ doneAt: done ? now : null })
    .where(eq(tasks.id, id))
    .returning({ id: tasks.id });
  if (!changed.length) throw new Refusal("That task isn't there any more.");
}

/** Moves a task one place up or down, and leaves every task with a place of its own. */
export async function moveTask(tx: Tx, id: string, by: -1 | 1): Promise<void> {
  const [task] = await tx.select({ projectId: tasks.projectId }).from(tasks).where(eq(tasks.id, id));
  if (!task) throw new Refusal(GONE);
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

/** Takes a task away. Its time stays on the project. */
export async function deleteTask(tx: Tx, id: string): Promise<void> {
  await tx.update(timeEntries).set({ taskId: null }).where(eq(timeEntries.taskId, id));
  const gone = await tx.delete(tasks).where(eq(tasks.id, id)).returning({ id: tasks.id });
  if (!gone.length) throw new Refusal(GONE);
}
