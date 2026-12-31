import { asc, eq } from "drizzle-orm";
import type { Tx } from "./db";
import { Refusal } from "./refusal";
import { savedViews } from "./schema";

export type SavedView = { id: string; name: string; query: string };

export async function viewsOf(tx: Tx): Promise<SavedView[]> {
  return tx
    .select({ id: savedViews.id, name: savedViews.name, query: savedViews.query })
    .from(savedViews)
    .orderBy(asc(savedViews.name));
}

export async function saveView(tx: Tx, view: { name: string; query: string }): Promise<void> {
  const [added] = await tx.insert(savedViews).values(view).onConflictDoNothing().returning({ id: savedViews.id });
  if (!added) throw new Refusal(`You already have a view called ${view.name}. Choose another name.`);
}

export async function deleteView(tx: Tx, id: string): Promise<void> {
  await tx.delete(savedViews).where(eq(savedViews.id, id));
}
