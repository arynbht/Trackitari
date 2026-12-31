import type { Tx } from "./db";
import { business, clients, projects, timeEntries } from "./schema";

export type Step = { title: string; why: string; href: string; done: boolean };

/**
 * What someone still has to do before Trackitari is useful to them, or null once it is all done or
 * they put it away. Each step is done when the facts say so, not when someone ticks it.
 */
export async function setupGuide(tx: Tx): Promise<Step[] | null> {
  const [mine] = await tx.select().from(business);
  if (!mine || mine.guideHidden) return null;
  const steps = [
    {
      title: "Set your rate and address",
      why: "The rate prices your time. The address goes on your invoices.",
      href: "/settings",
      done: mine.address !== "" && mine.rateCents !== null,
    },
    {
      title: "Add a client",
      why: "Who the work is for.",
      href: "/clients?new=client",
      done: (await tx.$count(clients)) > 0,
    },
    {
      title: "Add a project",
      why: "Time goes on a project, so every client needs one.",
      href: "/clients?new=project",
      done: (await tx.$count(projects)) > 0,
    },
    {
      title: "Add your first time",
      why: "Press New, or Ctrl K and type it.",
      href: "/time",
      done: (await tx.$count(timeEntries)) > 0,
    },
  ];
  return steps.every((step) => step.done) ? null : steps;
}

export async function hideGuide(tx: Tx): Promise<void> {
  await tx.update(business).set({ guideHidden: true });
}
