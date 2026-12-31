import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { projects, tasks, timeEntries } from "@/db/schema";
import { Refusal } from "./action";
import { changeable, refuseVoided } from "./locked-time";
import type { Member } from "./member";
import { billableOn } from "./time";

export type ManyChange =
  | { kind: "project"; projectId: string }
  | { kind: "task"; taskId: string | null }
  | { kind: "billable"; billable: boolean }
  | { kind: "delete" };

const GONE = "Some of this time isn't there any more. Reload the page.";

/** Changes all of these entries, or none of them when one can't change. */
export async function changeMany(tx: Db, member: Member, ids: string[], change: ManyChange): Promise<void> {
  const wanted = [...new Set(ids)];
  const entries = await changeable(tx, member, wanted);
  if (entries.length !== wanted.length) throw new Refusal(GONE);
  if (entries.some((entry) => entry.minutes === null))
    throw new Refusal("One of these is still running. Stop it first.");
  const these = and(inArray(timeEntries.id, wanted), eq(timeEntries.workspaceId, member.workspaceId));
  if (change.kind === "delete") {
    await refuseVoided(tx, wanted);
    await tx.delete(timeEntries).where(these);
    return;
  }
  const projectIds = [...new Set(entries.map((entry) => entry.projectId))];
  await tx
    .update(timeEntries)
    .set(await whatChanges(tx, member, projectIds, change))
    .where(these);
}

async function whatChanges(
  tx: Db,
  member: Member,
  projectIds: string[],
  change: Exclude<ManyChange, { kind: "delete" }>,
) {
  switch (change.kind) {
    case "project":
      return moveTo(tx, member, projectIds, change.projectId);
    case "task":
      if (change.taskId) await refuseOtherProjects(tx, member, projectIds, change.taskId);
      return { taskId: change.taskId };
    case "billable":
      if (change.billable) await refuseFixedPrices(tx, projectIds);
      return { billable: change.billable };
  }
}

/** The database gives each entry the new project's rate. */
async function moveTo(tx: Db, member: Member, from: string[], projectId: string) {
  const [project] = await tx
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.workspaceId, member.workspaceId)));
  if (!project) throw new Refusal("That project isn't there any more. Reload the page.");
  if (from.every((id) => id === projectId)) throw new Refusal("All of this is on that project already.");
  return {
    projectId,
    taskId: sql`case when ${timeEntries.projectId} = ${projectId} then ${timeEntries.taskId} end`,
    billable: billableOn(projectId),
  };
}

async function refuseOtherProjects(tx: Db, member: Member, projectIds: string[], taskId: string) {
  const [task] = await tx
    .select({ projectId: tasks.projectId, project: projects.name })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(and(eq(tasks.id, taskId), eq(tasks.workspaceId, member.workspaceId)));
  if (!task) throw new Refusal("That task isn't there any more. Reload the page.");
  if (projectIds.some((id) => id !== task.projectId)) {
    throw new Refusal(`That task belongs to ${task.project}, and some of this time is on another project.`);
  }
}

/** The price covers the hours, so charging for them too would bill the work twice. */
async function refuseFixedPrices(tx: Db, projectIds: string[]) {
  const found = await tx
    .select({ name: projects.name, fixedCents: projects.fixedCents })
    .from(projects)
    .where(inArray(projects.id, projectIds));
  const fixed = found.find((project) => project.fixedCents !== null);
  if (fixed) throw new Refusal(`${fixed.name} isn't billed by the hour, so its time can't be billable.`);
}

export async function changeNote(tx: Db, member: Member, id: string, note: string): Promise<void> {
  const [entry] = await changeable(tx, member, [id]);
  if (!entry) throw new Refusal("That time isn't there any more. Reload the page.");
  await tx.update(timeEntries).set({ note }).where(eq(timeEntries.id, id));
}
