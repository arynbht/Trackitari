import { eq, inArray } from "drizzle-orm";
import { beforeEach, describe, expect, test } from "vitest";
import type { Store, Tx } from "./db";
import { memoryStore } from "./memory";
import { messageFrom } from "./refusal";
import { clients, invoiceLines, invoices, projects, tasks, timeEntries } from "./schema";
import { changeMany, changeNote, type ManyChange } from "./time-changes";

let store: Store;
let usual = "";
let dear = "";
let ids: string[] = [];
beforeEach(async () => {
  ({ store } = await memoryStore());
  await store.write(async (tx) => {
    const project = async (client: typeof clients.$inferInsert, name: string) => {
      const [made] = await tx.insert(clients).values(client).returning();
      const [added] = await tx.insert(projects).values({ clientId: made!.id, name }).returning();
      return added!.id;
    };
    usual = await project({ name: "Usual", rateCents: 10_000 }, "Usual project");
    dear = await project({ name: "Dear", rateCents: 20_000, noteRequired: true }, "Dear project");
    const time = { projectId: usual, workDate: "2026-12-08" };
    const entries = await tx
      .insert(timeEntries)
      .values([
        { ...time, minutes: 60, note: "One" },
        { ...time, minutes: 30, note: "Two" },
      ])
      .returning();
    ids = entries.map((entry) => entry.id);
  });
});

const run = <T>(work: (tx: Tx) => Promise<T>) => store.write(work);
const change = (what: ManyChange, which = ids) => run((tx) => changeMany(tx, which, what));
const now = () => run((tx) => tx.select().from(timeEntries).where(inArray(timeEntries.id, ids)));
const refusal = (work: Promise<unknown>) => work.then(() => "it was allowed", messageFrom);

describe("changing many at once", () => {
  test("a move takes the new project's rate, and leaves the old task", async () => {
    await run(async (tx) => {
      const [task] = await tx.insert(tasks).values({ projectId: usual, name: "A" }).returning();
      await tx.update(timeEntries).set({ taskId: task!.id });
    });
    await change({ kind: "project", projectId: dear });
    for (const entry of await now()) expect(entry).toMatchObject({ projectId: dear, rateCents: 20_000, taskId: null });
  });

  test("a move keeps time that was made not billable by hand", async () => {
    await change({ kind: "billable", billable: false }, ids.slice(0, 1));
    await change({ kind: "project", projectId: dear });
    expect((await now()).map((entry) => [entry.note, entry.billable]).sort()).toEqual([
      ["One", false],
      ["Two", true],
    ]);
  });

  test("time that moves to work nobody pays for stops being billable, and comes back", async () => {
    await run((tx) => tx.update(projects).set({ billable: false }).where(eq(projects.id, dear)));
    await change({ kind: "project", projectId: dear });
    expect((await now()).map((entry) => entry.billable)).toEqual([false, false]);
    await change({ kind: "project", projectId: usual });
    expect((await now()).map((entry) => entry.billable)).toEqual([true, true]);
  });

  test("a task goes on time of its own project only", async () => {
    const add = (projectId: string) =>
      run(async (tx) => {
        const [made] = await tx.insert(tasks).values({ projectId, name: "A" }).returning();
        return made!.id;
      });
    const right = await add(usual);
    await change({ kind: "task", taskId: right });
    expect((await now()).map((entry) => entry.taskId)).toEqual([right, right]);
    expect(await refusal(change({ kind: "task", taskId: await add(dear) }))).toMatch(/belongs to Dear project/);
    await change({ kind: "task", taskId: null });
    expect((await now()).map((entry) => entry.taskId)).toEqual([null, null]);
  });

  test("billable goes off and on, except on a fixed price", async () => {
    await change({ kind: "billable", billable: false });
    expect((await now()).map((entry) => entry.billable)).toEqual([false, false]);
    await run((tx) => tx.update(projects).set({ fixedCents: 100_000, billable: false }).where(eq(projects.id, usual)));
    expect(await refusal(change({ kind: "billable", billable: true }))).toMatch(/isn't billed by the hour/);
  });

  test("delete removes them all", async () => {
    await change({ kind: "delete" });
    expect(await now()).toEqual([]);
  });
});

describe("all or nothing", () => {
  test("an entry that is gone stops the whole change", async () => {
    const [first = "", second = ""] = ids;
    await change({ kind: "delete" }, [first]);
    expect(await refusal(change({ kind: "delete" }, [first, second]))).toMatch(/isn't there any more/);
    expect(await now()).toHaveLength(1);
  });

  test("so does a timer that is still running", async () => {
    const running = await run(async (tx) => {
      const [made] = await tx
        .insert(timeEntries)
        .values({ projectId: usual, workDate: "2026-12-08", startedAt: new Date("2026-12-08T10:00:00Z") })
        .returning();
      return made!.id;
    });
    expect(await refusal(change({ kind: "delete" }, [...ids, running]))).toMatch(/still running/);
    expect(await now()).toHaveLength(2);
  });

  test("so does an empty note where the client wants one", async () => {
    await run((tx) => changeNote(tx, ids[0] ?? "", ""));
    expect(await refusal(change({ kind: "project", projectId: dear }))).toMatch(/wants a note/);
    expect((await now()).some((entry) => entry.projectId === dear)).toBe(false);
  });
});

describe("time on a numbered invoice", () => {
  const issueFor = (which: string[]) =>
    run(async (tx) => {
      const [project] = await tx.select().from(projects).where(eq(projects.id, usual));
      const [invoice] = await tx
        .insert(invoices)
        .values({ clientId: project!.clientId, currency: "USD", termsDays: 14 })
        .returning();
      await tx
        .insert(invoiceLines)
        .values(which.map((id, position) => ({ invoiceId: invoice!.id, position, timeEntryId: id, amountCents: 100 })));
      await tx
        .update(invoices)
        .set({ number: 1001, issueDate: "2026-12-09", dueDate: "2026-12-23", issuedAt: new Date("2026-12-09") })
        .where(eq(invoices.id, invoice!.id));
    });

  const everyChange = async (): Promise<ManyChange[]> => {
    const [task] = await run((tx) => tx.insert(tasks).values({ projectId: usual, name: "A" }).returning());
    return [
      { kind: "project", projectId: dear },
      { kind: "task", taskId: task!.id },
      { kind: "billable", billable: false },
      { kind: "delete" },
    ];
  };

  test("stops every kind of change to all of them, and says how many", async () => {
    await issueFor(ids.slice(0, 1));
    const before = await now();
    for (const what of await everyChange()) {
      expect(await refusal(change(what))).toBe(
        "Nothing was changed. Of these 2, 1 is billed already. Leave it out and try again.",
      );
    }
    expect(await now()).toEqual(before);
  });

  test("says what to do when it is the only one chosen", async () => {
    await issueFor(ids);
    expect(await refusal(change({ kind: "delete" }, ids.slice(0, 1)))).toBe(
      "This time is billed, so it can't change. Cancel its invoice first, or undo its import.",
    );
  });
});

test("a note changes in place", async () => {
  await run((tx) => changeNote(tx, ids[0] ?? "", "Better words"));
  expect((await now()).map((entry) => entry.note)).toContain("Better words");
});
