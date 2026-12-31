import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { refusal, testDatabase } from "@test/database";
import { estimateLines, estimates, invites, memberships, profiles } from "@/db/schema";
import type { Db } from "@/db/client";
import { acceptInvite, TOKEN } from "./join";
import { hashToken, newToken } from "./tokens";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const HOUR = 60 * 60_000;

/** An invite to a new workspace for someone who has signed in, and what their link holds. */
async function invited({ hours = 24, to }: { hours?: number; to?: string } = {}) {
  const ws = await d.workspace();
  const guest = await d.person("");
  const token = newToken();
  await d.as(ws.owner, (tx) =>
    tx.insert(invites).values({
      workspaceId: ws.id,
      email: to ?? `${guest}@example.com`,
      role: "member",
      tokenHash: hashToken(token),
      invitedBy: ws.owner,
      expiresAt: new Date(Date.now() + hours * HOUR),
    }),
  );
  const accept = (as = guest) => d.as(as, (tx) => acceptInvite(tx, as, token, "Robin"));
  return { ws, guest, token, accept };
}

describe("joining a team", () => {
  test("puts the person in, in the role they were invited to, with their name", async () => {
    const { ws, guest, token, accept } = await invited();
    expect(token).toMatch(TOKEN);
    expect(await accept()).toBe(ws.id);
    const rows = await d.as(guest, (tx) => tx.select().from(memberships).where(eq(memberships.userId, guest)));
    expect(rows).toMatchObject([{ workspaceId: ws.id, role: "member" }]);
    const [me] = await d.as(guest, (tx) => tx.select().from(profiles).where(eq(profiles.id, guest)));
    expect(me?.name).toBe("Robin");
  });

  test("works once, only in time, and only for the address it was sent to", async () => {
    const used = await invited();
    await used.accept();
    expect(await refusal(used.accept())).toBe("This invite can't be used.");
    expect(await refusal((await invited({ hours: -1 })).accept())).toBe("This invite can't be used.");
    expect(await refusal((await invited({ to: "else@example.com" })).accept())).toBe("This invite can't be used.");
    const { accept } = await invited();
    expect(await refusal(accept(await d.person()))).toBe("This invite can't be used.");
  });
});

describe("a client's answer to an estimate", () => {
  async function offered(validUntil: string | null = null) {
    const ws = await d.workspace();
    const token = newToken();
    const id = await d.as(ws.owner, async (tx) => {
      await tx.execute(sql`insert into client_links (workspace_id, client_id, token_hash, expires_at)
        values (${ws.id}, ${ws.clientId}, ${hashToken(token)}, now() + interval '1 day')`);
      const [estimate] = await tx
        .insert(estimates)
        .values({ workspaceId: ws.id, clientId: ws.clientId, title: "Login", validUntil })
        .returning();
      if (!estimate) throw new Error("No estimate");
      await tx.insert(estimateLines).values({
        workspaceId: ws.id,
        estimateId: estimate.id,
        position: 1,
        description: "All of it",
        amountCents: 1000,
      });
      await tx.update(estimates).set({ sentAt: new Date() }).where(eq(estimates.id, estimate.id));
      return estimate.id;
    });
    const answer = (accept: boolean, estimate = id) =>
      d.asLink(hashToken(token), (tx) => tx.execute(sql`select public.answer_estimate(${estimate}, ${accept})`));
    const read = () => d.as(ws.owner, (tx) => tx.select().from(estimates).where(eq(estimates.id, id)));
    return { ws, id, answer, read };
  }
  const CLOSED = "This estimate can't be answered any more.";

  test("is kept, and can't be changed", async () => {
    const { answer, read } = await offered();
    await answer(true);
    expect((await read())[0]).toMatchObject({ acceptedAt: expect.any(Date), declinedAt: null });
    expect(await refusal(answer(false))).toBe(CLOSED);
  });

  test("comes too late once the estimate has run out", async () => {
    expect(await refusal((await offered("2020-01-01")).answer(true))).toBe(CLOSED);
  });

  test("is to what was sent, which nobody can change or delete", async () => {
    const { ws, id, answer, read } = await offered();
    const change = (work: (tx: Db) => Promise<unknown>) => refusal(d.as(ws.owner, work));
    const mine = eq(estimates.id, id);
    expect(await change((tx) => tx.update(estimates).set({ title: "More" }).where(mine))).toMatch(/can't be changed/);
    expect(await change((tx) => tx.delete(estimates).where(mine))).toMatch(/can't be deleted/);
    expect(await change((tx) => tx.update(estimateLines).set({ amountCents: 1 }))).toMatch(/can't be changed/);
    await answer(true);
    expect(await change((tx) => tx.update(estimates).set({ acceptedAt: null }).where(mine))).toMatch(/be changed/);
    await d.as(ws.owner, (tx) => tx.update(estimates).set({ projectId: ws.projectId }).where(mine));
    expect((await read())[0]?.projectId).toBe(ws.projectId);
  });

  test("can't be given for another client's estimate", async () => {
    const theirs = await offered();
    const { answer } = await offered();
    expect(await refusal(answer(true, theirs.id))).toBe(CLOSED);
    expect((await theirs.read())[0]?.acceptedAt).toBeNull();
  });
});
