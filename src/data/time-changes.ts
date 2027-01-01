import { and, eq, inArray, sql } from "drizzle-orm";
import type { Tx } from "./db";
import { projects, tasks, timeEntries } from "./schema";
import { Refusal } from "./refusal";
import { billableOn, entriesOf } from "./time";
import { isBilled } from "./unbilled";
import { lockedBecause } from "@/domain/locked";

export type ManyChange =
  | { kind: "project"; projectId: string }
  | { kind: "task"; taskId: string | null }
  | { kind: "billable"; billable: boolean }
  | { kind: "delete" };

const GONE = "Some of this time isn't there any more.";

/** Changes all of these entries, or none of them when one can't change. */
export async function changeMany(tx: Tx, ids: string[], change: ManyChange): Promise<void> {
  const wanted = [...new Set(ids)];
  const entries = await entriesOf(tx, wanted);
  if (entries.length !== wanted.length) throw new Refusal(GONE);
  if (entries.some((entry) => entry.minutes === null))
    throw new Refusal("One of these is still running. Stop it first.");
  const these = inArray(timeEntries.id, wanted);
  await refuseBilled(tx, wanted);
  if (change.kind === "delete") {
    await tx.delete(timeEntries).where(these);
    return;
  }
  const projectIds = [...new Set(entries.map((entry) => entry.projectId))];
  await tx
    .update(timeEntries)
    .set(await whatChanges(tx, projectIds, change))
    .where(these);
}

async function refuseBilled(tx: Tx, ids: string[]) {
  const billed = await tx
    .select({ id: timeEntries.id })
    .from(timeEntries)
    .where(and(inArray(timeEntries.id, ids), isBilled));
  const why = lockedBecause({ all: ids.length, billed: billed.length });
  if (why) throw new Refusal(why);
}

async function whatChanges(tx: Tx, projectIds: string[], change: Exclude<ManyChange, { kind: "delete" }>) {
  switch (change.kind) {
    case "project":
      return moveTo(tx, projectIds, change.projectId);
    case "task":
      if (change.taskId) await refuseOtherProjects(tx, projectIds, change.taskId);
      return { taskId: change.taskId };
    case "billable":
      if (change.billable) await refuseFixedPrices(tx, projectIds);
      return { billable: change.billable };
  }
}

/** The database gives each entry the new project's rate. */
async function moveTo(tx: Tx, from: string[], projectId: string) {
  const [project] = await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId));
  if (!project) throw new Refusal("That project isn't there any more.");
  if (from.every((id) => id === projectId)) throw new Refusal("All of this is on that project already.");
  return {
    projectId,
    taskId: sql`case when ${timeEntries.projectId} = ${projectId} then ${timeEntries.taskId} end`,
    billable: billableOn(projectId),
  };
}

async function refuseOtherProjects(tx: Tx, projectIds: string[], taskId: string) {
  const [task] = await tx
    .select({ projectId: tasks.projectId, project: projects.name })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(eq(tasks.id, taskId));
  if (!task) throw new Refusal("That task isn't there any more.");
  if (projectIds.some((id) => id !== task.projectId)) {
    throw new Refusal(`That task belongs to ${task.project}, and some of this time is on another project.`);
  }
}

/** The price covers the hours, so charging for them too would bill the work twice. */
async function refuseFixedPrices(tx: Tx, projectIds: string[]) {
  const found = await tx
    .select({ name: projects.name, fixedCents: projects.fixedCents })
    .from(projects)
    .where(inArray(projects.id, projectIds));
  const fixed = found.find((project) => project.fixedCents !== null);
  if (fixed) throw new Refusal(`${fixed.name} isn't billed by the hour, so its time can't be billable.`);
}

export async function changeNote(tx: Tx, id: string, note: string): Promise<void> {
  const [entry] = await entriesOf(tx, [id]);
  if (!entry) throw new Refusal("That time isn't there any more.");
  await tx.update(timeEntries).set({ note }).where(eq(timeEntries.id, id));
}
