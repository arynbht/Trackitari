"use server";

import type { Route } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { asUser } from "@/db/client";
import { messageFrom } from "@/server/action";
import { env } from "@/server/env";
import { acceptInvite, TOKEN } from "@/server/join";
import { currentUserId, WORKSPACE_COOKIE } from "@/server/member";
import { logFailure } from "@/server/log";

const A_YEAR = 365 * 24 * 60 * 60;

export async function join(token: string, _: string | null, form: FormData): Promise<string | null> {
  if (!TOKEN.test(token)) return "This invite can't be used.";
  const userId = await currentUserId();
  if (!userId) redirect(`/sign-in?join=${token}` as Route);
  const name = String(form.get("name") ?? "")
    .trim()
    .slice(0, 120);
  let workspace: string;
  try {
    workspace = await asUser(userId, (tx) => acceptInvite(tx, userId, token, name));
  } catch (error) {
    const message = messageFrom(error);
    if (message) return `${message} It may be used, too old, or for another address. Ask for a new one.`;
    logFailure("Joining failed", error);
    return "That didn't work. Try again.";
  }
  (await cookies()).set(WORKSPACE_COOKIE, workspace, {
    httpOnly: true,
    sameSite: "lax",
    secure: !env.demo,
    path: "/",
    maxAge: A_YEAR,
  });
  redirect("/today");
}
