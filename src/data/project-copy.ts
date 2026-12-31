import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "./db";
import { projects, tasks } from "./schema";
import { Refusal } from "./refusal";
import { clientOf, refuseSameCode, refuseSameName } from "./projects";

export const copyForm = z.object({
  projectId: z.uuid(),
  clientId: z.uuid("Choose a client."),
  name: z.string().trim().min(1, "Enter the new project's name.").max(160, "That name is too long."),
  code: z.string().trim().max(20, "Keep the code under 20 letters."),
});

/**
 * A new project with the same settings, rates and tasks, none of them finished. Its time, bills, costs,
 * notes stay where they are. Returns the new one's id.
 */
export async function copyProject(tx: Tx, input: z.output<typeof copyForm>): Promise<string> {
  const { projectId, clientId, name, code } = input;
  const [from] = await tx.select().from(projects).where(eq(projects.id, projectId));
  if (!from) throw new Refusal("That project isn't there any more.");
  if (!(await clientOf(tx, clientId))) throw new Refusal("That client isn't there.");
  await refuseSameName(tx, { id: null, clientId, name });
  await refuseSameCode(tx, { id: null, code });
  const { rateCents, budgetMinutes, budgetCents, budgetEvery, fixedCents, billable } = from;
  const [made] = await tx
    .insert(projects)
    .values({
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
  const plan = await tx
    .select({ name: tasks.name, estimateMinutes: tasks.estimateMinutes, position: tasks.position })
    .from(tasks)
    .where(eq(tasks.projectId, projectId));
  if (plan.length) await tx.insert(tasks).values(plan.map((task) => ({ projectId: made.id, ...task })));
  return made.id;
}
