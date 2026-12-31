import "server-only";
import { asc, eq, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { memberships, profiles } from "@/db/schema";
import type { Member } from "./member";

export type Teammate = { userId: string; name: string };

/** Someone's name, or their address until they have given one. */
export const nameOf = sql<string>`coalesce(nullif(${profiles.name}, ''), ${profiles.email}, 'Someone who left')`;

/** Everyone who works here now, the first to join first. */
export async function teamOf(tx: Db, member: Member): Promise<Teammate[]> {
  return tx
    .select({ userId: memberships.userId, name: nameOf })
    .from(memberships)
    .innerJoin(profiles, eq(profiles.id, memberships.userId))
    .where(eq(memberships.workspaceId, member.workspaceId))
    .orderBy(asc(memberships.createdAt), asc(profiles.name));
}
