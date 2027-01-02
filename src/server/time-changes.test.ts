import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { inArray } from "drizzle-orm";
import { first, ownerOf, refusal, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { billedTime, clients, invoices, projects, tasks, timeEntries } from "@/db/schema";
import type { Member } from "./member";
import { deleteEntry } from "./time";
import { changeMany, changeNote, type ManyChange } from "./time-changes";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

async function setUp() {
  const ws = await d.workspace();
  const owner = ownerOf(ws);
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);
  const { ids, dear } = await run(async (tx) => {
    const time = { workspaceId: ws.id, userId: ws.owner, projectId: ws.projectId, workDate: "2026-12-08" };
    const entries = await tx
      .insert(timeEntries)
      .values([
        { ...time, minutes: 60, note: "One" },
        { ...time, minutes: 30, note: "Two" },
      ])
      .returning();
    const client = first(
      await tx
        .insert(clients)
        .values({ workspaceId: ws.id, name: "Dear", rateCents: 20000, noteRequired: true })
        .returning(),
    );
    const dear = first(
      await tx.insert(projects).values({ workspaceId: ws.id, clientId: client.id, name: "Dear project" }).returning(),
    );
    return { ids: entries.map((entry) => entry.id), dear };
  });
  const change = (what: ManyChange, which = ids, who = owner) =>
    d.as(who.userId, (tx) => changeMany(tx, who, which, what));
  const now = () => run((tx) => tx.select().from(timeEntries).where(inArray(timeEntries.id, ids)));
  return { ws, owner, run, ids, dear, change, now };
}

const bill = async (ws: { id: string; owner: string; clientId: string }, entryId: string) => {
  const invoice = await d.as(ws.owner, async (tx) =>
    first(
      await tx
        .insert(invoices)
        .values({
          workspaceId: ws.id,
          clientId: ws.clientId,
          number: "INV-1",
          currency: "USD",
          issueDate: "2026-12-01",
          dueDate: "2026-12-31",
        })
        .returning(),
    ),
  );
  await d.asServer((tx) =>
    tx.insert(billedTime).values({ workspaceId: ws.id, invoiceId: invoice.id, timeEntryId: entryId }),
  );
};

describe("changing many at once", () => {
  test("a move takes the new project's rate, and leaves the old task", async () => {
    const { change, now, dear } = await setUp();
    await change({ kind: "project", projectId: dear.id });
    for (const entry of await now())
      expect(entry).toMatchObject({ projectId: dear.id, rateCents: 20000, taskId: null });
  });

  test("a task goes on time of its own project only", async () => {
    const { ws, run, change, now, dear } = await setUp();
    const add = (projectId: string) =>
      run(async (tx) => first(await tx.insert(tasks).values({ workspaceId: ws.id, projectId, name: "A" }).returning()));
    const right = await add(ws.projectId);
    await change({ kind: "task", taskId: right.id });
    expect((await now()).map((entry) => entry.taskId)).toEqual([right.id, right.id]);
    const wrong = await add(dear.id);
    expect(await refusal(change({ kind: "task", taskId: wrong.id }))).toMatch(/belongs to Dear project/);
    await change({ kind: "task", taskId: null });
    expect((await now()).map((entry) => entry.taskId)).toEqual([null, null]);
  });

  test("billable goes off and on, except on a fixed price", async () => {
    const { ws, run, change, now } = await setUp();
    await change({ kind: "billable", billable: false });
    expect((await now()).map((entry) => entry.billable)).toEqual([false, false]);
    await run((tx) =>
      tx
        .update(projects)
        .set({ fixedCents: 100000, billable: false })
        .where(inArray(projects.id, [ws.projectId])),
    );
    expect(await refusal(change({ kind: "billable", billable: true }))).toMatch(/isn't billed by the hour/);
  });

  test("delete removes them all", async () => {
    const { change, now } = await setUp();
    await change({ kind: "delete" });
    expect(await now()).toEqual([]);
  });
});

describe("all or nothing", () => {
  const CHANGES: ManyChange[] = [
    { kind: "billable", billable: false },
    { kind: "task", taskId: null },
    { kind: "delete" },
  ];

  test("one billed entry stops the whole change, in plain words", async () => {
    const { ws, ids, change, now } = await setUp();
    await bill(ws, first(ids));
    for (const what of CHANGES) expect(await refusal(change(what))).toMatch(/on an invoice/);
    expect((await now()).map((entry) => entry.billable)).toEqual([true, true]);
  });

  test("so does one approved entry", async () => {
    const { owner, run, ids, change, now } = await setUp();
    await run((tx) =>
      tx
        .update(timeEntries)
        .set({ approvedAt: new Date(), approvedBy: owner.userId })
        .where(inArray(timeEntries.id, [first(ids)])),
    );
    for (const what of CHANGES) expect(await refusal(change(what))).toMatch(/approved/);
    expect((await now()).map((entry) => entry.billable)).toEqual([true, true]);
  });

  test("so does an entry that is someone else's, for a member", async () => {
    const { ws, owner, ids, change, now } = await setUp();
    const samId = await d.join(ws.id, "member");
    const sam: Member = { ...owner, userId: samId, role: "member", canManage: false };
    const own = await d.as(samId, async (tx) =>
      first(
        await tx
          .insert(timeEntries)
          .values({ workspaceId: ws.id, userId: samId, projectId: ws.projectId, workDate: "2026-12-08", minutes: 10 })
          .returning(),
      ),
    );
    expect(await refusal(change({ kind: "delete" }, [own.id, first(ids)], sam))).toMatch(/isn't there any more/);
    expect(await now()).toHaveLength(2);
    await change({ kind: "delete" }, [own.id], sam);
  });

  test("so does an empty note where the client wants one", async () => {
    const { owner, run, ids, change, now, dear } = await setUp();
    await run((tx) => changeNote(tx, owner, first(ids), ""));
    expect(await refusal(change({ kind: "project", projectId: dear.id }))).toMatch(/wants a note/);
    expect((await now()).some((entry) => entry.projectId === dear.id)).toBe(false);
  });
});

test("a note changes in place, and not once it is billed", async () => {
  const { ws, owner, run, ids, now } = await setUp();
  const id = first(ids);
  await run((tx) => changeNote(tx, owner, id, "Better words"));
  expect((await now()).map((entry) => entry.note)).toContain("Better words");
  await bill(ws, id);
  expect(await refusal(run((tx) => changeNote(tx, owner, id, "Other words")))).toMatch(/on an invoice/);
});

test("time from a void invoice stays on record, and the refusal says which", async () => {
  const { ws, ids, run, change, owner } = await setUp();
  await bill(ws, ids[0]!);
  const at = new Date("2026-12-09T15:00:00Z");
  await run((tx) => tx.update(invoices).set({ sentAt: at }));
  await run((tx) => tx.update(invoices).set({ voidedAt: at }));
  expect(await refusal(change({ kind: "delete" }))).toMatch(/^Some of this time was on INV-1, which is void/);
  expect(await refusal(run((tx) => deleteEntry(tx, owner, ids[0]!)))).toMatch(/^This time was on INV-1/);
});

test("another workspace's client is never named, even by a refusal", async () => {
  const { dear } = await setUp();
  const other = await d.workspace();
  const entry = { workspaceId: other.id, userId: other.owner, projectId: dear.id, workDate: "2026-12-08", minutes: 5 };
  const adding = d.as(other.owner, (tx) => tx.insert(timeEntries).values(entry));
  const why = await adding.then(
    () => "saved",
    (error: Error) => `${error.message} ${String(error.cause)}`,
  );
  expect(why).not.toBe("saved");
  expect(why).not.toContain("Dear");
});
