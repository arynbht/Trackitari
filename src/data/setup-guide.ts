import { eq } from "drizzle-orm";
import { payLines } from "@/domain/bank";
import { loadBank } from "./bank";
import type { Tx } from "./db";
import { business, calendars, clients, folders, projects, timeEntries } from "./schema";

export type Step = { title: string; why: string; href: string; done: boolean };

type Business = typeof business.$inferSelect;

/**
 * What someone still has to do before Trackitari is useful to them, or null once it is all done or
 * they put it away. Each step is done when the facts say so, not when someone ticks it.
 */
export async function setupGuide(tx: Tx): Promise<Step[] | null> {
  const [mine] = await tx.select().from(business);
  if (!mine || mine.guideHidden) return null;
  const steps = [
    rateAndAddress(mine),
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
      title: "Connect a tool",
      why: "Commits, Claude Code or a calendar fill in your day.",
      href: "/settings/tools",
      done: await aToolIsOn(tx, mine),
    },
    {
      title: "Add your first time",
      why: "Press New, or Ctrl K and type it.",
      href: "/time",
      done: (await tx.$count(timeEntries)) > 0,
    },
    {
      title: "Say how you get paid",
      why: "Your bank details go on your invoices.",
      href: "/settings",
      done: payLines(await loadBank(tx)).length > 0,
    },
  ];
  return steps.every((step) => step.done) ? null : steps;
}

/** A rate given on the first page is not asked for again. */
function rateAndAddress({ rateCents, address }: Business): Step {
  const hasRate = rateCents !== null;
  return {
    title: hasRate ? "Add your address" : "Set your rate and address",
    why: hasRate ? "It goes on your invoices." : "The rate prices your time. The address goes on your invoices.",
    href: "/settings",
    done: hasRate && address !== "",
  };
}

async function aToolIsOn(tx: Tx, { claudeCode }: Business): Promise<boolean> {
  if (claudeCode) return true;
  if ((await tx.$count(folders, eq(folders.notForAClient, false))) > 0) return true;
  return (await tx.$count(calendars)) > 0;
}

export async function hideGuide(tx: Tx): Promise<void> {
  await tx.update(business).set({ guideHidden: true });
}
