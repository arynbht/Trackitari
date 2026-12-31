import type { Db } from "@/db/client";
import { timeEntries } from "@/db/schema";
import { messageFrom } from "@/server/action";
import type { Member } from "@/server/member";
import { first, ownerOf, type testDatabase } from "./database";

type Database = Awaited<ReturnType<typeof testDatabase>>;

/** A workspace with its owner, and someone in it who is only a member. */
export async function projectAtWork(d: Database) {
  const ws = await d.workspace();
  const owner = ownerOf(ws);
  const sam = await d.join(ws.id, "member");
  const member: Member = { ...owner, userId: sam, role: "member", canManage: false };
  const as = <T>(who: Member, work: (tx: Db) => Promise<T>) => d.as(who.userId, work);
  const run = <T>(work: (tx: Db) => Promise<T>) => as(owner, work);
  const log = (hours: number, values: Partial<typeof timeEntries.$inferInsert> = {}) =>
    run((tx) =>
      tx
        .insert(timeEntries)
        .values({
          workspaceId: ws.id,
          userId: ws.owner,
          projectId: ws.projectId,
          workDate: "2026-12-09",
          minutes: hours * 60,
          ...values,
        })
        .returning()
        .then(first),
    );
  return { ws, owner, member, as, run, log };
}

/** What someone is told when a change is refused. */
export async function toldWhy(work: Promise<unknown>): Promise<string | null> {
  try {
    await work;
  } catch (error) {
    return messageFrom(error);
  }
  throw new Error("Expected a refusal, and it saved.");
}
