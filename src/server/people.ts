import "server-only";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { memberships, profiles, workspaces } from "@/db/schema";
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
