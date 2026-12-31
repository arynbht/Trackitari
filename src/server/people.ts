import "server-only";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { memberships, personTerms, profiles, workspaces } from "@/db/schema";
import { parseMoney } from "@/domain/money";
import { Refusal } from "./action";
import type { Member } from "./member";

export type Person = Member & { githubLogin: string };

/** Everyone in a workspace, for work done while nobody is signed in. */
export async function peopleOf(service: Db, workspaceId: string): Promise<Person[]> {
  const rows = await service
    .select({
      userId: profiles.id,
      name: profiles.name,
      email: profiles.email,
      githubLogin: profiles.githubLogin,
      role: memberships.role,
      workspaceId: workspaces.id,
      workspaceName: workspaces.name,
      currency: workspaces.currency,
      timezone: workspaces.timezone,
    })
    .from(memberships)
    .innerJoin(profiles, eq(profiles.id, memberships.userId))
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .where(eq(memberships.workspaceId, workspaceId));
  return rows.map((row) => ({ ...row, canManage: row.role !== "member" }));
}

/** What someone is paid for an hour, and how much of a week they work. */
export type Terms = {
  contractor: boolean;
  /** Null when nobody has said. */
  payCents: number | null;
  weekMinutes: number;
};

/** The week of someone nobody has set one for. The database has the same default. */
export const USUAL_WEEK = 40 * 60;

/** The terms that have been set, by person. The database shows them to owners and managers only. */
export async function termsOf(tx: Db, member: Member): Promise<Map<string, Terms>> {
  if (!member.canManage) return new Map();
  const { userId, contractor, payCents, weekMinutes } = personTerms;
  const rows = await tx
    .select({ userId, contractor, payCents, weekMinutes })
    .from(personTerms)
    .where(eq(personTerms.workspaceId, member.workspaceId));
  return new Map(rows.map(({ userId: id, ...terms }) => [id, terms]));
}

/** What the window sends: the pay and the hours as typed. */
export const termsForm = z
  .object({
    userId: z.uuid(),
    contractor: z.boolean(),
    pay: z
      .string()
      .trim()
      .transform((text, context) => {
        if (!text) return null;
        const cents = parseMoney(text);
        if (cents !== null) return cents;
        context.addIssue({ code: "custom", message: "Enter the pay for an hour as an amount, such as 55 or 42.50." });
        return z.NEVER;
      }),
    weekHours: z
      .string()
      .trim()
      .transform((text, context) => {
        const minutes = /^\d{1,3}(\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 60) : -1;
        if (minutes >= 0 && minutes <= 7 * 24 * 60) return minutes;
        context.addIssue({ code: "custom", message: "Enter the hours in their week as a number, such as 40 or 37.5." });
        return z.NEVER;
      }),
  })
  .transform(({ userId, contractor, pay, weekHours }) => ({
    userId,
    terms: { contractor, payCents: pay, weekMinutes: weekHours },
  }));

export async function saveTerms(tx: Db, member: Member, userId: string, terms: Terms): Promise<void> {
  if (!member.canManage) throw new Refusal("Only an owner or a manager can change what someone is paid.");
  const [here] = await tx
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(and(eq(memberships.workspaceId, member.workspaceId), eq(memberships.userId, userId)));
  if (!here) throw new Refusal("They are no longer on the team. Reload the page.");
  await tx
    .insert(personTerms)
    .values({ workspaceId: member.workspaceId, userId, ...terms })
    .onConflictDoUpdate({ target: [personTerms.workspaceId, personTerms.userId], set: terms });
}
