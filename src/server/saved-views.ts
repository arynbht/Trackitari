import "server-only";
import { and, asc, eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { savedViews } from "@/db/schema";
import { Refusal } from "./action";
import type { Member } from "./member";

export type SavedView = { id: string; name: string; query: string };

const mine = (member: Member) =>
  and(eq(savedViews.workspaceId, member.workspaceId), eq(savedViews.userId, member.userId));

export async function viewsOf(tx: Db, member: Member): Promise<SavedView[]> {
  return tx
    .select({ id: savedViews.id, name: savedViews.name, query: savedViews.query })
    .from(savedViews)
    .where(mine(member))
    .orderBy(asc(savedViews.name));
}

export async function saveView(tx: Db, member: Member, view: { name: string; query: string }): Promise<void> {
  const [added] = await tx
    .insert(savedViews)
    .values({ workspaceId: member.workspaceId, userId: member.userId, ...view })
    .onConflictDoNothing()
    .returning({ id: savedViews.id });
  if (!added) throw new Refusal(`You already have a view called ${view.name}. Choose another name.`);
}

export async function deleteView(tx: Db, member: Member, id: string): Promise<void> {
  await tx.delete(savedViews).where(and(mine(member), eq(savedViews.id, id)));
}
