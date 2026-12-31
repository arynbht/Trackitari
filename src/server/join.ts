import "server-only";
import { eq, sql } from "drizzle-orm";
import { rowsOf, type Db } from "@/db/client";
import { profiles } from "@/db/schema";
import { hashToken } from "./tokens";

/** What a link's secret looks like. Anything else never reaches the database or an address. */
export const TOKEN = /^[\w-]{43}$/;

export async function personOf(tx: Db, userId: string): Promise<{ name: string; email: string } | null> {
  const [person] = await tx
    .select({ name: profiles.name, email: profiles.email })
    .from(profiles)
    .where(eq(profiles.id, userId));
  return person ?? null;
}

/**
 * Joins the workspace an invite is for and returns its id. The database checks that the invite was
 * sent to this person's address, is unused and hasn't run out.
 */
export async function acceptInvite(tx: Db, userId: string, token: string, name: string): Promise<string> {
  const [joined] = rowsOf<{ id: string }>(
    await tx.execute(sql`select public.accept_invite(${hashToken(token)}) as id`),
  );
  if (!joined) throw new Error("The invite was accepted but no workspace came back");
  if (name) await tx.update(profiles).set({ name }).where(eq(profiles.id, userId));
  return joined.id;
}
