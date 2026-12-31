import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "@/db/client";
import { clientLinks } from "@/db/schema";
import { env } from "./env";
import type { Member } from "./member";
import { hashToken, newToken } from "./tokens";

const A_YEAR = 365 * 24 * 60 * 60_000;

/** A new link to a client's page. This is the only time the link can be read. */
export async function newClientLink(tx: Db, member: Member, clientId: string, now: Date): Promise<string> {
  const token = newToken();
  await tx.insert(clientLinks).values({
    workspaceId: member.workspaceId,
    clientId,
    tokenHash: hashToken(token),
    expiresAt: new Date(now.getTime() + A_YEAR),
  });
  return `${env.appUrl}/c/${token}`;
}

/** Turns off every link a client has, for when one was sent to the wrong person. */
export async function turnOffClientLinks(tx: Db, member: Member, clientId: string, now: Date): Promise<void> {
  await tx
    .update(clientLinks)
    .set({ revokedAt: now })
    .where(
      and(
        eq(clientLinks.workspaceId, member.workspaceId),
        eq(clientLinks.clientId, clientId),
        isNull(clientLinks.revokedAt),
      ),
    );
}
