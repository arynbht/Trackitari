import "server-only";
import { asc, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { asUser } from "@/db/client";
import { DEMO_USER_ID } from "@/db/demo/sample";
import { memberships, profiles, workspaces } from "@/db/schema";
import { env } from "./env";
import { supabase } from "./supabase";

export type Member = {
  userId: string;
  name: string;
  email: string;
  role: "owner" | "manager" | "member";
  canManage: boolean;
  workspaceId: string;
  workspaceName: string;
  currency: string;
  timezone: string;
};

export const WORKSPACE_COOKIE = "workspace";

/** Who is signed in, checked against the sign-in server's signature, or null. */
export const currentUserId = cache(async (): Promise<string | null> => {
  if (env.demo) return DEMO_USER_ID;
  const { data } = await (await supabase()).auth.getClaims();
  return data?.claims.sub ?? null;
});

/**
 * The signed-in person in the workspace they have open. Sends anyone else to sign in, or to make
 * their first workspace. Call it first in every page and every action.
 */
export const requireMember = cache(async (): Promise<Member> => {
  const userId = await currentUserId();
  if (!userId) redirect("/sign-in");
  const wanted = (await cookies()).get(WORKSPACE_COOKIE)?.value;
  const mine = await asUser(userId, (tx) =>
    tx
      .select({
        userId: profiles.id,
        name: profiles.name,
        email: profiles.email,
        role: memberships.role,
        workspaceId: workspaces.id,
        workspaceName: workspaces.name,
        currency: workspaces.currency,
        timezone: workspaces.timezone,
      })
      .from(memberships)
      .innerJoin(profiles, eq(profiles.id, memberships.userId))
      .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
      .where(eq(memberships.userId, userId))
      .orderBy(asc(memberships.createdAt)),
  );
  const member = mine.find((m) => m.workspaceId === wanted) ?? mine[0];
  if (!member) redirect("/welcome");
  return { ...member, canManage: member.role !== "member" };
});
