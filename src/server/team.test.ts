import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { first, ownerOf, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { billedTime, invites, invoices, memberships, timeEntries } from "@/db/schema";
import { messageFrom } from "./action";
import type { Member } from "./member";
import {
  approveWeek,
  cancelInvite,
  changeRole,
  invite,
  pendingInvites,
  removeMember,
  reopenWeek,
  weekOf,
} from "./team";
import { hashToken } from "./tokens";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const MONDAY = "2026-12-07";
const WEEK = 7 * 24 * 60 * 60_000;

async function setUp() {
  const ws = await d.workspace();
  const owner = ownerOf(ws);
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);

  async function teammate(role: "owner" | "manager" | "member"): Promise<Member> {
    const userId = await d.join(ws.id, role);
    return { ...owner, userId, role, canManage: role !== "member" };
  }

  async function log(who: Member, minutes: number, workDate = MONDAY): Promise<string> {
    const made = await d.as(who.userId, (tx) =>
      tx
        .insert(timeEntries)
        .values({ workspaceId: ws.id, userId: who.userId, projectId: ws.projectId, workDate, minutes })
        .returning({ id: timeEntries.id }),
    );
    return first(made).id;
  }

  const entry = async (id: string) =>
    first(await run((tx) => tx.select().from(timeEntries).where(eq(timeEntries.id, id))));
  const roleOf = async (userId: string) =>
    (
      await run((tx) =>
        tx
          .select({ role: memberships.role })
          .from(memberships)
          .where(and(eq(memberships.workspaceId, ws.id), eq(memberships.userId, userId))),
      )
    )[0]?.role;
  const invitations = () => run((tx) => tx.select().from(invites).where(eq(invites.workspaceId, ws.id)));

  return { ws, owner, run, teammate, log, entry, roleOf, invitations };
}

/** Both the honest non-owner and one the app wrongly believes to be an owner. */
const asBelieved = (who: Member): Member[] => [who, { ...who, role: "owner", canManage: true }];

async function refused(work: Promise<unknown>): Promise<string | null> {
  try {
    await work;
  } catch (error) {
    return messageFrom(error);
  }
  throw new Error("Expected a refusal, and it saved.");
}

/** Someone who has signed up with that email opens the link. */
async function accept(token: string, email: string) {
  const userId = await d.person();
  await d.query(sql`update public.profiles set email = ${email} where id = ${userId}`);
  return d.as(userId, (tx) => tx.execute(sql`select public.accept_invite(${hashToken(token)})`));
}

describe("inviting someone", () => {
  test("the link joins them, and only its hash is kept, for 7 days", async () => {
    const { owner, run, invitations, ws } = await setUp();
    const before = Date.now();
    const token = await run((tx) => invite(tx, owner, "new@example.com", "manager"));
    const after = Date.now();

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const kept = first(await invitations());
    expect(kept.tokenHash).toBe(hashToken(token));
    expect(JSON.stringify(kept)).not.toContain(token);
    expect(kept.expiresAt.getTime()).toBeGreaterThanOrEqual(before + WEEK);
    expect(kept.expiresAt.getTime()).toBeLessThanOrEqual(after + WEEK);

    await accept(token, "new@example.com");
    const roles = await run((tx) => tx.select().from(memberships).where(eq(memberships.workspaceId, ws.id)));
    expect(roles.map((m) => m.role).sort()).toEqual(["manager", "owner"]);
    expect(await run((tx) => pendingInvites(tx, owner))).toEqual([]);
  });

  test("a cancelled invite opens nothing", async () => {
    const { owner, run, invitations } = await setUp();
    const token = await run((tx) => invite(tx, owner, "new@example.com", "member"));
    const [waiting] = await run((tx) => pendingInvites(tx, owner));
    expect(waiting).toMatchObject({ email: "new@example.com", role: "member" });

    await run((tx) => cancelInvite(tx, owner, waiting!.id));
    expect(await invitations()).toEqual([]);
    expect(await refused(accept(token, "new@example.com"))).toBe("This invite can't be used.");
  });

  test("inviting the same address again ends the earlier link", async () => {
    const { owner, run, invitations } = await setUp();
    const old = await run((tx) => invite(tx, owner, "new@example.com", "member"));
    const fresh = await run((tx) => invite(tx, owner, " New@Example.com ", "manager"));
    expect((await invitations()).map((i) => i.tokenHash)).toEqual([hashToken(fresh)]);
    expect(await refused(accept(old, "new@example.com"))).toBe("This invite can't be used.");
  });

  test("someone already on the team is not invited", async () => {
    const { owner, run, teammate, invitations } = await setUp();
    const sam = await teammate("member");
    const again = run((tx) => invite(tx, owner, `${sam.userId.toUpperCase()}@example.com`, "manager"));
    expect(await refused(again)).toBe("They are already on the team.");
    expect(await invitations()).toEqual([]);
  });

  test("nobody is invited as an owner", async () => {
    const { owner, run, invitations } = await setUp();
    const asOwner = run((tx) => invite(tx, owner, "new@example.com", "owner"));
    expect(await refused(asOwner)).toBe("Nobody can be invited as an owner.");
    expect(await invitations()).toEqual([]);
  });

  test("only an owner invites or cancels, whatever the app believes about them", async () => {
    const { owner, run, teammate, invitations } = await setUp();
    await run((tx) => invite(tx, owner, "new@example.com", "member"));
    const waiting = first(await invitations());
    for (const role of ["manager", "member"] as const) {
      const person = await teammate(role);
      for (const who of asBelieved(person)) {
        const inviting = d.as(person.userId, (tx) => invite(tx, who, "other@example.com", "member"));
        expect(await refused(inviting)).not.toBeNull();
        const cancelling = d.as(person.userId, (tx) => cancelInvite(tx, who, waiting.id));
        expect(await refused(cancelling)).not.toBeNull();
      }
    }
    expect(await invitations()).toEqual([waiting]);
  });
});

describe("roles and removing people", () => {
  test("an owner changes a role and removes someone", async () => {
    const { owner, run, teammate, roleOf } = await setUp();
    const sam = await teammate("member");
    await run((tx) => changeRole(tx, owner, sam.userId, "manager"));
    expect(await roleOf(sam.userId)).toBe("manager");
    await run((tx) => removeMember(tx, owner, sam.userId));
    expect(await roleOf(sam.userId)).toBeUndefined();
  });

  test("removing someone stops their running timer and keeps the time, up to a day", async () => {
    const { ws, owner, run, teammate, entry } = await setUp();
    for (const [hoursAgo, kept] of [
      [2, 120],
      [30, 1440],
    ] as const) {
      const sam = await teammate("member");
      const running = first(
        await d.as(sam.userId, (tx) =>
          tx
            .insert(timeEntries)
            .values({
              workspaceId: ws.id,
              userId: sam.userId,
              projectId: ws.projectId,
              workDate: MONDAY,
              startedAt: new Date(Date.now() - hoursAgo * 60 * 60_000),
            })
            .returning({ id: timeEntries.id }),
        ),
      );
      await run((tx) => removeMember(tx, owner, sam.userId));
      expect(await entry(running.id)).toMatchObject({ minutes: kept, sourceLabel: "Stopped when removed" });
    }
  });

  test("a manager or a member changes and removes nobody", async () => {
    const { ws, teammate, roleOf } = await setUp();
    const other = await teammate("member");
    for (const role of ["manager", "member"] as const) {
      const person = await teammate(role);
      for (const who of asBelieved(person)) {
        for (const userId of [other.userId, ws.owner]) {
          const changing = d.as(person.userId, (tx) => changeRole(tx, who, userId, "manager"));
          expect(await refused(changing)).not.toBeNull();
          const removing = d.as(person.userId, (tx) => removeMember(tx, who, userId));
          expect(await refused(removing)).not.toBeNull();
        }
        const promoting = d.as(person.userId, (tx) => changeRole(tx, who, person.userId, "owner"));
        expect(await refused(promoting)).not.toBeNull();
      }
      const leaving = d.as(person.userId, (tx) => removeMember(tx, person, person.userId));
      expect(await refused(leaving)).toBe("Only an owner can change roles or remove people.");
      expect(await roleOf(person.userId)).toBe(role);
    }
    expect(await roleOf(other.userId)).toBe("member");
    expect(await roleOf(ws.owner)).toBe("owner");
  });

  test("the last owner stays an owner, in the database's words", async () => {
    const { ws, owner, run, roleOf } = await setUp();
    const words = "A workspace needs at least one owner.";
    expect(await refused(run((tx) => changeRole(tx, owner, ws.owner, "manager")))).toBe(words);
    expect(await refused(run((tx) => removeMember(tx, owner, ws.owner)))).toBe(words);
    expect(await roleOf(ws.owner)).toBe("owner");
  });

  test("with a second owner, the first can step down", async () => {
    const { ws, owner, run, teammate, roleOf } = await setUp();
    await teammate("owner");
    await run((tx) => changeRole(tx, owner, ws.owner, "member"));
    expect(await roleOf(ws.owner)).toBe("member");
  });
});

describe("a week's hours", () => {
  test("lists each person's finished minutes and whether the week is approved", async () => {
    const { ws, owner, run, teammate, log } = await setUp();
    const sam = await teammate("member");
    await log(sam, 60);
    await log(sam, 30, "2026-12-13");
    await log(sam, 500, "2026-12-06");
    await log(sam, 500, "2026-12-14");
    await d.as(sam.userId, (tx) =>
      tx.insert(timeEntries).values({
        workspaceId: ws.id,
        userId: sam.userId,
        projectId: ws.projectId,
        workDate: MONDAY,
        startedAt: new Date("2026-12-07T09:00:00Z"),
      }),
    );

    const week = await run((tx) => weekOf(tx, owner, MONDAY));
    expect(week).toMatchObject([
      { userId: ws.owner, role: "owner", minutes: 0, waitingMinutes: 0, approved: false, canReopen: false },
      { userId: sam.userId, role: "member", minutes: 90, waitingMinutes: 90, approved: false, canReopen: false },
    ]);
    expect(week[1]!.name).toMatch(/^Person/);
  });

  test("a member sees their own hours and nobody else's", async () => {
    const { ws, owner, teammate, log } = await setUp();
    const sam = await teammate("member");
    await log(owner, 45);
    await log(sam, 60);
    const week = await d.as(sam.userId, (tx) => weekOf(tx, sam, MONDAY));
    expect(week.map((p) => [p.userId, p.minutes])).toEqual([
      [ws.owner, null],
      [sam.userId, 60],
    ]);
  });

  test("an owner or a manager approves one person's week, and can reopen it", async () => {
    const { owner, teammate, log, entry } = await setUp();
    const sam = await teammate("member");
    const pat = await teammate("member");
    const mine = await log(sam, 60);
    const nextWeek = await log(sam, 60, "2026-12-14");
    const theirs = await log(pat, 60);

    for (const who of [owner, await teammate("manager")]) {
      const as = <T>(work: (tx: Db) => Promise<T>) => d.as(who.userId, work);
      await as((tx) => approveWeek(tx, who, sam.userId, MONDAY));
      expect(await entry(mine)).toMatchObject({ approvedBy: who.userId, approvedAt: expect.any(Date) });
      expect((await entry(nextWeek)).approvedAt).toBeNull();
      expect((await entry(theirs)).approvedAt).toBeNull();
      const week = await as((tx) => weekOf(tx, who, MONDAY));
      expect(week.find((p) => p.userId === sam.userId)).toMatchObject({
        minutes: 60,
        waitingMinutes: 0,
        approved: true,
        canReopen: true,
      });

      await as((tx) => reopenWeek(tx, who, sam.userId, MONDAY));
      expect(await entry(mine)).toMatchObject({ approvedBy: null, approvedAt: null });
    }
  });

  test("approving again leaves what was already approved as it was", async () => {
    const { owner, run, teammate, log, entry } = await setUp();
    const sam = await teammate("member");
    const early = await log(sam, 60);
    await run((tx) => approveWeek(tx, owner, sam.userId, MONDAY));
    const stamped = await entry(early);
    const late = await log(sam, 15);

    const week = await run((tx) => weekOf(tx, owner, MONDAY));
    expect(week[1]).toMatchObject({ minutes: 75, waitingMinutes: 15, approved: false, canReopen: true });
    await run((tx) => approveWeek(tx, owner, sam.userId, MONDAY));
    expect((await entry(early)).approvedAt).toEqual(stamped.approvedAt);
    expect((await entry(late)).approvedAt).not.toBeNull();
  });

  test("time on an invoice is left as it is, and the rest of the week still changes", async () => {
    const { ws, owner, run, teammate, log, entry } = await setUp();
    const sam = await teammate("member");
    const billed = await log(sam, 60);
    const open = await log(sam, 30);
    await run(async (tx) => {
      const invoice = first(
        await tx
          .insert(invoices)
          .values({ workspaceId: ws.id, clientId: ws.clientId, issueDate: "2026-12-01", dueDate: "2027-01-01" })
          .returning(),
      );
      await tx.insert(billedTime).values({ workspaceId: ws.id, invoiceId: invoice.id, timeEntryId: billed });
    });

    await run((tx) => approveWeek(tx, owner, sam.userId, MONDAY));
    expect((await entry(billed)).approvedAt).toBeNull();
    expect((await entry(open)).approvedAt).not.toBeNull();
    const week = await run((tx) => weekOf(tx, owner, MONDAY));
    expect(week[1]).toMatchObject({ minutes: 90, waitingMinutes: 0, approved: true });

    await run((tx) => reopenWeek(tx, owner, sam.userId, MONDAY));
    expect((await entry(open)).approvedAt).toBeNull();
  });

  test("a member can neither approve nor reopen, their own week or another's", async () => {
    const { owner, run, teammate, log, entry } = await setUp();
    const sam = await teammate("member");
    const pat = await teammate("member");
    const mine = await log(sam, 60);
    const theirs = await log(pat, 60);

    const attempt = async (work: typeof approveWeek) => {
      for (const who of asBelieved(sam)) {
        for (const userId of [sam.userId, pat.userId]) {
          expect(await refused(d.as(sam.userId, (tx) => work(tx, who, userId, MONDAY)))).not.toBeNull();
        }
      }
    };
    await attempt(approveWeek);
    expect((await entry(mine)).approvedAt).toBeNull();
    expect((await entry(theirs)).approvedAt).toBeNull();

    await run((tx) => approveWeek(tx, owner, sam.userId, MONDAY));
    await run((tx) => approveWeek(tx, owner, pat.userId, MONDAY));
    await attempt(reopenWeek);
    expect((await entry(mine)).approvedAt).not.toBeNull();
    expect((await entry(theirs)).approvedAt).not.toBeNull();
  });
});
