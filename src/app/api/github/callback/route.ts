import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { asService } from "@/db/client";
import { now } from "@/server/clock";
import { reachableRepos, tokenFor } from "@/server/github/api";
import { STATE_COOKIE } from "@/server/github/state";
import { catchUp, connectRepos } from "@/server/github/sync";
import { requireMember } from "@/server/member";
import { logFailure } from "@/server/log";

/** Where GitHub sends someone back. Asks GitHub what they can reach, and connects those repositories. */
export async function GET(request: NextRequest): Promise<void> {
  const member = await requireMember();
  const jar = await cookies();
  const wanted = jar.get(STATE_COOKIE)?.value;
  jar.delete({ name: STATE_COOKIE, path: "/api/github" });
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  if (!member.canManage || !code || !wanted || state !== wanted) redirect("/connections?github=failed");
  try {
    const reachable = await reachableRepos(await tokenFor(code));
    await asService((tx) => connectRepos(tx, member.workspaceId, reachable));
    await catchUp(member.workspaceId, now());
  } catch (error) {
    logFailure("Connecting GitHub failed", error);
    redirect("/connections?github=failed");
  }
  redirect("/connections?github=connected");
}
