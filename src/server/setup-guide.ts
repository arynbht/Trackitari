import "server-only";
import { and, eq, isNotNull } from "drizzle-orm";
import type { Route } from "next";
import type { Db } from "@/db/client";
import { clients, invoices, projects, timeEntries, workspaces } from "@/db/schema";
import type { Member } from "./member";

/** Holds the workspace whose guide someone put away. */
export const GUIDE_COOKIE = "guide-hidden";

export type Step = { title: string; why: string; href: Route; done: boolean };

/**
 * What a new business still has to do before its first invoice, or null once that invoice has gone.
 * Each step is done when the facts say so, not when someone ticks it.
 */
export async function setupGuide(tx: Db, member: Member): Promise<Step[] | null> {
  if (member.role !== "owner") return null;
  const ws = member.workspaceId;
  if (await tx.$count(invoices, and(eq(invoices.workspaceId, ws), isNotNull(invoices.sentAt)))) return null;
  const [business] = await tx
    .select({ rate: workspaces.defaultRateCents, address: workspaces.address })
    .from(workspaces)
    .where(eq(workspaces.id, ws));
  const client = await tx.$count(clients, eq(clients.workspaceId, ws));
  const project = await tx.$count(projects, eq(projects.workspaceId, ws));
  const time = await tx.$count(timeEntries, eq(timeEntries.workspaceId, ws));
  return [
    {
      title: "Set your rate and address",
      why: "The rate prices your time. The address goes on your invoices.",
      href: "/settings",
      done: !!business?.address && business.rate !== null,
    },
    { title: "Add a client", why: "Who the work is for.", href: "/clients?new=client" as Route, done: client > 0 },
    {
      title: "Add a project",
      why: "Time goes on a project, so every client needs one.",
      href: "/clients?new=project" as Route,
      done: project > 0,
    },
    {
      title: "Connect your calendar and GitHub",
      why: "Meetings and commits then suggest time you forgot. You can skip this one.",
      href: "/connections",
      done: false,
    },
    { title: "Add your first time", why: "Press New, or Ctrl K and type it.", href: "/time", done: time > 0 },
    { title: "Send your first invoice", why: "It is made from the time you added.", href: "/money", done: false },
  ];
}
