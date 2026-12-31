import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { asc, eq, sql } from "drizzle-orm";
import { first, ownerOf, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { clientLinks, clients, estimateLines, estimates, projects } from "@/db/schema";
import { messageFrom } from "./action";
import {
  deleteEstimate,
  estimateOf,
  listEstimates,
  saveEstimate,
  sendEstimate,
  startProject,
  type EstimateInput,
} from "./estimates";
import type { Member } from "./member";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const SENT_ON = new Date("2026-12-09T15:00:00Z");

async function setUp() {
  const ws = await d.workspace();
  const member = ownerOf(ws);
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);

  const input: EstimateInput = {
    id: null,
    clientId: ws.clientId,
    title: "Booking page",
    validUntil: "2099-01-31",
    lines: [
      { description: "Design", minutes: 90, rateCents: 11000 },
      { description: "Domain name", amountCents: 2500 },
    ],
  };
  const save = (changes: Partial<EstimateInput> = {}) =>
    run((tx) => saveEstimate(tx, member, { ...input, ...changes }));
  const send = (id: string) => run((tx) => sendEstimate(tx, member, id, SENT_ON));
  const remove = (id: string) => run((tx) => deleteEstimate(tx, member, id));
  const start = (id: string) => run((tx) => startProject(tx, member, id));
  const show = (id: string) => run((tx) => estimateOf(tx, member, id));
  const list = () => run((tx) => listEstimates(tx, member));
  const stored = async (id: string) =>
    first(await run((tx) => tx.select().from(estimates).where(eq(estimates.id, id))));
  const linesOf = (id: string) =>
    run((tx) =>
      tx.select().from(estimateLines).where(eq(estimateLines.estimateId, id)).orderBy(asc(estimateLines.position)),
    );
  const projectsNamed = (name: string) => run((tx) => tx.select().from(projects).where(eq(projects.name, name)));

  /** The client answers from their own link, the only way an estimate is answered. */
  async function answer(id: string, accept: boolean) {
    const hash = crypto.randomUUID();
    await run((tx) =>
      tx.insert(clientLinks).values({
        workspaceId: ws.id,
        clientId: ws.clientId,
        tokenHash: hash,
        expiresAt: new Date("2099-01-01"),
      }),
    );
    await d.asLink(hash, (tx) => tx.execute(sql`select public.answer_estimate(${id}, ${accept})`));
  }

  async function answered(accept: boolean, changes: Partial<EstimateInput> = {}) {
    const id = await save(changes);
    await send(id);
    await answer(id, accept);
    return id;
  }

  return { ws, member, input, run, save, send, remove, start, show, list, stored, linesOf, projectsNamed, answered };
}

async function refused(work: Promise<unknown>): Promise<string | null> {
  try {
    await work;
  } catch (error) {
    return messageFrom(error);
  }
  throw new Error("Expected a refusal, and it saved.");
}

describe("writing an estimate", () => {
  test("hours are priced at their rate to the nearest cent and fixed lines keep their amount, in order", async () => {
    const { input, save, stored, linesOf, ws } = await setUp();
    const half = { description: "Half", minutes: 30, rateCents: 101 };
    const id = await save({ lines: [...input.lines, half] });
    expect(await stored(id)).toMatchObject({
      clientId: ws.clientId,
      title: "Booking page",
      validUntil: "2099-01-31",
      sentAt: null,
    });
    expect(await linesOf(id)).toMatchObject([
      { position: 1, description: "Design", minutes: 90, rateCents: 11000, amountCents: 16500 },
      { position: 2, description: "Domain name", minutes: null, rateCents: null, amountCents: 2500 },
      { position: 3, ...half, amountCents: 51 },
    ]);
  });

  test("changing an estimate replaces all of its lines", async () => {
    const { save, stored, linesOf, list } = await setUp();
    const id = await save();
    const again = await save({
      id,
      title: "Booking pages",
      validUntil: null,
      lines: [
        { description: "Hosting", amountCents: 900 },
        { description: "Build", minutes: 60, rateCents: 12000 },
      ],
    });
    expect(again).toBe(id);
    expect(await stored(id)).toMatchObject({ title: "Booking pages", validUntil: null });
    expect(await linesOf(id)).toMatchObject([
      { position: 1, description: "Hosting" },
      { position: 2, description: "Build" },
    ]);
    expect(await list()).toHaveLength(1);
  });

  test("an estimate has from 1 to 50 lines", async () => {
    const { save, linesOf, list } = await setUp();
    const lines = (count: number) => Array.from({ length: count }, () => ({ description: "Work", amountCents: 100 }));
    for (const count of [0, 51]) {
      expect(await refused(save({ lines: lines(count) }))).toBe("An estimate has from 1 to 50 lines.");
    }
    expect(await list()).toEqual([]);
    expect(await linesOf(await save({ lines: lines(50) }))).toHaveLength(50);
  });

  test("a title is needed, and is short enough to name a project", async () => {
    const { save, stored } = await setUp();
    expect(await refused(save({ title: "   " }))).toBe("Give the estimate a title.");
    expect(await refused(save({ title: "a".repeat(161) }))).toBe("Keep the title to 160 characters or fewer.");
    expect(await stored(await save({ title: "  Booking  " }))).toMatchObject({ title: "Booking" });
  });
});

describe("sending and deleting", () => {
  test("sending stamps the time once", async () => {
    const { member, run, save, send, stored, list } = await setUp();
    const id = await save();
    await send(id);
    const later = run((tx) => sendEstimate(tx, member, id, new Date("2026-12-20T00:00:00Z")));
    expect(await refused(later)).toBe("This estimate was already sent, so it can't be changed or deleted.");
    expect((await stored(id)).sentAt).toEqual(SENT_ON);
    expect(await list()).toMatchObject([{ sentAt: SENT_ON }]);
  });

  test("a sent estimate can't be changed or deleted, and the refusal says why", async () => {
    const { save, send, remove, stored, linesOf } = await setUp();
    const id = await save();
    await send(id);
    const why = "This estimate was already sent, so it can't be changed or deleted.";
    expect(await refused(save({ id, title: "Cheaper" }))).toBe(why);
    expect(await refused(remove(id))).toBe(why);
    expect(await stored(id)).toMatchObject({ title: "Booking page" });
    expect(await linesOf(id)).toHaveLength(2);
  });

  test("an unsent estimate is deleted with its lines", async () => {
    const { save, remove, linesOf, list } = await setUp();
    const id = await save();
    await remove(id);
    expect(await list()).toEqual([]);
    expect(await linesOf(id)).toEqual([]);
  });
});

describe("reading estimates", () => {
  test("each one says who it is for, what it comes to and how long it takes", async () => {
    const { ws, save, show, list } = await setUp();
    const id = await save();
    const summary = {
      id,
      clientId: ws.clientId,
      clientName: "Test workspace client",
      color: "sun",
      title: "Booking page",
      totalCents: 19000,
      totalMinutes: 90,
      sentAt: null,
      status: "draft",
    };
    expect(await list()).toMatchObject([summary]);
    expect(await show(id)).toMatchObject({
      ...summary,
      validUntil: "2099-01-31",
      projectId: null,
      lines: [
        { description: "Design", minutes: 90, rateCents: 11000, amountCents: 16500 },
        { description: "Domain name", minutes: null, rateCents: null, amountCents: 2500 },
      ],
    });
  });

  test("an estimate is draft, sent, accepted or declined", async () => {
    const { save, send, show, answered } = await setUp();
    const sent = await save();
    await send(sent);
    expect(await show(await save())).toMatchObject({ status: "draft" });
    expect(await show(sent)).toMatchObject({ status: "sent" });
    expect(await show(await answered(true))).toMatchObject({ status: "accepted" });
    expect(await show(await answered(false))).toMatchObject({ status: "declined" });
  });

  test("an unanswered estimate expires the day after its last day, and an answered one never does", async () => {
    const { member, run, save, send, answered } = await setUp();
    const open = await save({ validUntil: "2099-01-31" });
    await send(open);
    const yes = await answered(true);
    const statusOn = (day: string, id: string) =>
      run(async (tx) => {
        await tx.execute(sql`select set_config('app.now', ${`${day}T12:00:00Z`}, true)`);
        return (await estimateOf(tx, member, id))?.status;
      });
    expect(await statusOn("2099-01-31", open)).toBe("sent");
    expect(await statusOn("2099-02-01", open)).toBe("expired");
    expect(await statusOn("2099-02-01", yes)).toBe("accepted");
  });

  test("an address that isn't an estimate's finds nothing", async () => {
    const { show } = await setUp();
    expect(await show("nonsense")).toBeNull();
    expect(await show(crypto.randomUUID())).toBeNull();
  });
});

describe("starting the project", () => {
  test("an accepted estimate makes a project with its title, its rate, and its hours as the budget", async () => {
    const { ws, start, stored, projectsNamed, answered } = await setUp();
    const hours = [90, 600].map((minutes) => ({ description: "Work", minutes, rateCents: 11000 }));
    const id = await answered(true, { lines: [...hours, { description: "Domain name", amountCents: 2500 }] });
    const projectId = await start(id);
    expect(await projectsNamed("Booking page")).toMatchObject([
      { id: projectId, clientId: ws.clientId, budgetMinutes: 690, rateCents: 11000 },
    ]);
    expect((await stored(id)).projectId).toBe(projectId);
  });

  test("asking twice gives the same project", async () => {
    const { start, projectsNamed, answered } = await setUp();
    const id = await answered(true);
    const projectId = await start(id);
    expect(await start(id)).toBe(projectId);
    expect(await projectsNamed("Booking page")).toHaveLength(1);
  });

  test("several rates leave the client's usual one, and only fixed amounts make a fixed price", async () => {
    const { start, projectsNamed, answered } = await setUp();
    const lines = [11000, 9000].map((rateCents) => ({ description: "Work", minutes: 60, rateCents }));
    await start(await answered(true, { title: "Two", lines }));
    await start(await answered(true, { title: "Logo", lines: [{ description: "Logo", amountCents: 50000 }] }));
    expect(await projectsNamed("Two")).toMatchObject([{ budgetMinutes: 120, rateCents: null }]);
    expect(await projectsNamed("Logo")).toMatchObject([{ budgetMinutes: null, fixedCents: 50000 }]);
  });

  test("an estimate the client hasn't accepted starts nothing", async () => {
    const { save, send, start, projectsNamed, answered } = await setUp();
    const sent = await save();
    await send(sent);
    for (const id of [await save(), sent, await answered(false)]) {
      expect(await refused(start(id))).toBe("A project starts once the client has accepted the estimate.");
    }
    expect(await projectsNamed("Booking page")).toEqual([]);
  });

  test("a client's project of the same name is never taken over", async () => {
    const { start, stored, answered } = await setUp();
    const id = await answered(true, { title: "project" });
    expect(await refused(start(id))).toBe("This client already has a project called Project.");
    expect((await stored(id)).projectId).toBeNull();
  });
});

describe("who can reach an estimate", () => {
  test("a member can't read or change one, whatever the app believes about them", async () => {
    const { ws, member, input, answered, save, stored, list } = await setUp();
    const draft = await save();
    const yes = await answered(true);
    const before = await list();
    const userId = await d.join(ws.id, "member");
    const honest: Member = { ...member, userId, role: "member", canManage: false };
    const forged: Member = { ...member, userId };
    for (const who of [honest, forged]) {
      const as = <T>(work: (tx: Db) => Promise<T>) => d.as(userId, work);
      expect(await as((tx) => listEstimates(tx, who))).toEqual([]);
      expect(await as((tx) => estimateOf(tx, who, draft))).toBeNull();
      for (const work of [
        (tx: Db) => saveEstimate(tx, who, input),
        (tx: Db) => saveEstimate(tx, who, { ...input, id: draft, title: "Mine" }),
        (tx: Db) => sendEstimate(tx, who, draft, SENT_ON),
        (tx: Db) => deleteEstimate(tx, who, draft),
        (tx: Db) => startProject(tx, who, yes),
      ]) {
        expect(await refused(as<unknown>(work))).toBeTruthy();
      }
    }
    expect(await list()).toEqual(before);
    expect(await stored(draft)).toMatchObject({ title: "Booking page", sentAt: null });
    expect(await stored(yes)).toMatchObject({ projectId: null });
  });

  test("another workspace's estimate is as if it weren't there", async () => {
    const theirs = await setUp();
    const draft = await theirs.save();
    const yes = await theirs.answered(true);
    const mine = await setUp();
    expect(await mine.list()).toEqual([]);
    expect(await mine.show(draft)).toBeNull();
    const gone = "That estimate isn't there any more. Reload the page.";
    expect(await refused(mine.save({ id: draft }))).toBe(gone);
    expect(await refused(mine.send(draft))).toBe(gone);
    expect(await refused(mine.remove(draft))).toBe(gone);
    expect(await refused(mine.start(yes))).toBe(gone);
    expect(await theirs.stored(draft)).toMatchObject({ title: "Booking page", sentAt: null });
    expect(await theirs.stored(yes)).toMatchObject({ projectId: null });
  });

  test("an estimate can't be written for another workspace's client", async () => {
    const theirs = await setUp();
    const mine = await setUp();
    expect(await refused(mine.save({ clientId: theirs.ws.clientId }))).toBe(
      "That client isn't there. Reload the page.",
    );
    expect(await mine.list()).toEqual([]);
    expect(await theirs.run((tx) => tx.select().from(clients))).toHaveLength(1);
  });

  test("someone in two workspaces sees only the open one's estimates", async () => {
    const theirs = await setUp();
    const draft = await theirs.save();
    const mine = await setUp();
    const both = await d.join(theirs.ws.id, "owner");
    await d.db.execute(
      sql`insert into public.memberships (workspace_id, user_id, role) values (${mine.ws.id}, ${both}, 'owner')`,
    );
    const here: Member = { ...mine.member, userId: both };
    expect(await d.as(both, (tx) => listEstimates(tx, here))).toEqual([]);
    expect(await d.as(both, (tx) => estimateOf(tx, here, draft))).toBeNull();
  });
});
