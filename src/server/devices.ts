import "server-only";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { deviceTokens, repos } from "@/db/schema";
import { recordEvents, suggestDays } from "./activity";
import type { Member } from "./member";
import { peopleOf } from "./people";
import { hashToken, newToken } from "./tokens";

const A_WEEK = 7 * 24 * 60 * 60_000;
const FIVE_MINUTES = 5 * 60_000;

export function devicesOf(tx: Db, member: Member) {
  return tx
    .select({ id: deviceTokens.id, name: deviceTokens.name, lastUsedAt: deviceTokens.lastUsedAt })
    .from(deviceTokens)
    .where(
      and(
        eq(deviceTokens.workspaceId, member.workspaceId),
        eq(deviceTokens.userId, member.userId),
        isNull(deviceTokens.revokedAt),
      ),
    )
    .orderBy(desc(deviceTokens.createdAt));
}

/** A key for one computer. This is the only time it can be read. */
export async function addDevice(tx: Db, member: Member, name: string): Promise<string> {
  const token = newToken();
  await tx
    .insert(deviceTokens)
    .values({ workspaceId: member.workspaceId, userId: member.userId, name, tokenHash: hashToken(token) });
  return token;
}

export async function removeDevice(tx: Db, member: Member, id: string, now: Date): Promise<void> {
  await tx
    .update(deviceTokens)
    .set({ revokedAt: now })
    .where(and(eq(deviceTokens.id, id), eq(deviceTokens.userId, member.userId)));
}

export type Sign = { repo: string; at: Date };

/**
 * Signs of life from someone's computer: that they were working in a repository, and when. Only
 * repositories linked to a project are kept, so other work never reaches the workspace. Returns
 * null for a key that is wrong, turned off, or whose person has left.
 */
export async function takeSigns(service: Db, token: string, signs: Sign[], now: Date): Promise<number | null> {
  const [device] = await service
    .select()
    .from(deviceTokens)
    .where(and(eq(deviceTokens.tokenHash, hashToken(token)), isNull(deviceTokens.revokedAt)));
  const person = device && (await peopleOf(service, device.workspaceId)).find((p) => p.userId === device.userId);
  if (!person) return null;
  await service.update(deviceTokens).set({ lastUsedAt: now }).where(eq(deviceTokens.id, device.id));

  const age = ({ at }: Sign) => now.getTime() - at.getTime();
  const recent = signs.filter((sign) => age(sign) < A_WEEK && age(sign) > -FIVE_MINUTES);
  if (!recent.length) return 0;
  const names = [...new Set(recent.map((sign) => sign.repo.toLowerCase()))];
  const linked = await service
    .select({ projectId: repos.projectId, fullName: repos.fullName })
    .from(repos)
    .where(and(eq(repos.workspaceId, device.workspaceId), inArray(sql`lower(${repos.fullName})`, names)));
  const events = recent.flatMap(({ repo, at }) => {
    const found = linked.find(({ fullName }) => fullName.toLowerCase() === repo.toLowerCase());
    if (!found) return [];
    // One mark for each five minutes is enough to see a stretch of work.
    const mark = new Date(Math.floor(at.getTime() / FIVE_MINUTES) * FIVE_MINUTES);
    return [
      {
        workspaceId: device.workspaceId,
        userId: device.userId,
        projectId: found.projectId,
        source: "claude_code" as const,
        externalId: `${found.fullName.toLowerCase()}@${mark.toISOString()}`,
        happenedAt: mark,
        title: "",
      },
    ];
  });
  const added = await recordEvents(service, events);
  await suggestDays(service, person, added, now);
  return added.length;
}
