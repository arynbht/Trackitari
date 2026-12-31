import "server-only";
import { asc, eq, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { asUser, rowsOf } from "@/db/client";
import { DEMO_USER_ID } from "@/db/demo/cast";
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

const WORKSPACE_COOKIE = "workspace";

/**
 * How far someone has got with signing in. `code` means their email was right and they still owe
 * the code from their app: nothing may be shown to them yet.
 */
export const signInStep = cache(async (): Promise<{ step: "email" | "code" } | { step: "in"; userId: string }> => {
  if (env.demo) return { step: "in", userId: DEMO_USER_ID };
  const { data } = await (await supabase()).auth.getClaims();
  if (!data?.claims.sub) return { step: "email" };
  const { sub: userId, aal } = data.claims;
  if (aal !== "aal2" && (await hasSecondStep(userId))) return { step: "code" };
  return { step: "in", userId };
});

/** Asked of the database, because what the browser holds could have been changed. */
async function hasSecondStep(userId: string): Promise<boolean> {
  const rows = await asUser(userId, (tx) => tx.execute(sql`select private.has_second_step() as has`));
  return rowsOf<{ has: boolean }>(rows)[0]?.has !== false;
}

/** Who is signed in, checked against the sign-in server's signature, or null. */
export const currentUserId = cache(async (): Promise<string | null> => {
  const signIn = await signInStep();
  return signIn.step === "in" ? signIn.userId : null;
});

const A_YEAR = 365 * 24 * 60 * 60;

/** Opens a workspace on this device. `requireMember` checks that the person is in it. */
export async function rememberWorkspace(id: string): Promise<void> {
  (await cookies()).set(WORKSPACE_COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: !env.demo,
    path: "/",
    maxAge: A_YEAR,
  });
}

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
