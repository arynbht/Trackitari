import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { projectRates, projects, tasks } from "@/db/schema";
import { Refusal } from "./action";
import type { Member } from "./member";
import { clientOf, refuseSameCode, refuseSameName } from "./projects";

export const copyForm = z.object({
  projectId: z.uuid(),
  clientId: z.uuid("Choose a client."),
  name: z.string().trim().min(1, "Enter the new project's name.").max(160, "That name is too long."),
  code: z.string().trim().max(20, "Keep the code under 20 letters."),
});

/**
 * A new project with the same settings, rates and tasks, none of them finished. Its time, bills, costs,
 * files, notes and repositories stay where they are. Returns the new one's id.
 */
export async function copyProject(tx: Db, member: Member, input: z.output<typeof copyForm>): Promise<string> {
  if (!member.canManage) throw new Refusal("Only an owner or a manager can copy a project.");
  const { projectId, clientId, name, code } = input;
  const { workspaceId } = member;
  const [from] = await tx
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.workspaceId, workspaceId)));
  if (!from) throw new Refusal("That project isn't there any more. Reload the page.");
  if (!(await clientOf(tx, member, clientId))) throw new Refusal("That client isn't there. Reload the page.");
  await refuseSameName(tx, { id: null, clientId, name });
  await refuseSameCode(tx, member, { id: null, code });
  const { rateCents, budgetMinutes, budgetCents, budgetEvery, fixedCents, billable } = from;
  const [made] = await tx
    .insert(projects)
    .values({
      workspaceId,
      clientId,
      name,
      code,
      rateCents,
      budgetMinutes,
      budgetCents,
      budgetEvery,
      fixedCents,
      billable,
    })
    .returning({ id: projects.id });
  if (!made) throw new Error("The copy was not saved");
  // Someone who has left can't be put on new work, or be given a rate for it.
  const worksHere = (person: typeof tasks.assignedTo | typeof projectRates.userId) =>
    sql<boolean>`private.works_here(${workspaceId}, ${person})`;
  const rates = await tx
    .select({ userId: projectRates.userId, rateCents: projectRates.rateCents })
    .from(projectRates)
    .where(and(eq(projectRates.projectId, projectId), worksHere(projectRates.userId)));
  if (rates.length) {
    await tx.insert(projectRates).values(rates.map((rate) => ({ workspaceId, projectId: made.id, ...rate })));
  }
  const plan = await tx
    .select({
      name: tasks.name,
      estimateMinutes: tasks.estimateMinutes,
      assignedTo: tasks.assignedTo,
      position: tasks.position,
      here: worksHere(tasks.assignedTo),
    })
    .from(tasks)
    .where(eq(tasks.projectId, projectId));
  if (plan.length) {
    await tx.insert(tasks).values(
      plan.map(({ here, assignedTo, ...task }) => ({
        workspaceId,
        projectId: made.id,
        ...task,
        assignedTo: here ? assignedTo : null,
      })),
    );
  }
  return made.id;
}
