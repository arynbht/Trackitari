import "server-only";
import { asc, eq, sql } from "drizzle-orm";
import { rowsOf, type Db } from "@/db/client";
import { memberships, workspaces } from "@/db/schema";

/** Every workspace someone is in, the first joined first. */
export function workspacesOf(tx: Db, userId: string) {
  return tx
    .select({ id: workspaces.id, name: workspaces.name, role: memberships.role })
    .from(memberships)
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .where(eq(memberships.userId, userId))
    .orderBy(asc(memberships.createdAt));
}

/** Makes a workspace with whoever is signed in as its owner. */
export async function newWorkspace(tx: Db, name: string, timezone: string): Promise<string> {
  const [made] = rowsOf<{ id: string }>(
    await tx.execute(sql`select public.create_workspace(${name}, ${timezone}) as id`),
  );
  if (!made) throw new Error("The workspace was not made");
  return made.id;
}
