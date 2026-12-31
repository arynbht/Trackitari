import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Route } from "next";
import { askUrl } from "@/server/github/api";
import { STATE_COOKIE } from "@/server/github/state";
import { env } from "@/server/env";
import { requireMember } from "@/server/member";

/** Sends a manager to GitHub, with a secret that has to come back in the same browser. */
export async function GET(): Promise<void> {
  const member = await requireMember();
  if (!member.canManage || !env.github) redirect("/connections");
  const state = randomBytes(32).toString("base64url");
  (await cookies()).set(STATE_COOKIE, state, {
    httpOnly: true,
    secure: !env.demo,
    sameSite: "lax",
    path: "/api/github",
    maxAge: 600,
  });
  redirect(askUrl(state) as Route);
}
