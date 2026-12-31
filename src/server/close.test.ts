import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { first, ownerOf, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { clients, expenses, invoices, profiles, projects, timeEntries } from "@/db/schema";
import { messageFrom } from "./action";
import { closeList, draftAll } from "./close";
import { unbilledByClient } from "./unbilled";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const NOW = new Date("2026-12-09T18:47:00Z");

async function setUp() {
  const ws = await d.workspace();
  const owner = ownerOf(ws);
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);
  const client = (name: string, rateCents: number) =>
    run(async (tx) => {
      const made = first(await tx.insert(clients).values({ workspaceId: ws.id, name, rateCents }).returning());
      const project = first(
        await tx
          .insert(projects)
          .values({ workspaceId: ws.id, clientId: made.id, name: `${name} work` })
          .returning(),
      );
      return { clientId: made.id, projectId: project.id };
    });
  const log = (userId: string, projectId: string, minutes: number, workDate = "2026-12-04") =>
    d.as(userId, (tx) =>
      tx.insert(timeEntries).values({ workspaceId: ws.id, userId, projectId, workDate, minutes, source: "typed" }),
    );
  const teammate = async (name: string) => {
    const userId = await d.join(ws.id, "member");
    await d.db.update(profiles).set({ name }).where(eq(profiles.id, userId));
    return userId;
  };
  const list = () => run((tx) => closeList(tx, owner));
  const drafts = () => run((tx) => tx.select().from(invoices).where(eq(invoices.workspaceId, ws.id)));
  return { ws, owner, run, client, log, teammate, list, drafts };
}

describe("the month-end list", () => {
  test("shows what is ready, the same as the Money page, and the most first", async () => {
    const { ws, run, client, log, list } = await setUp();
    const big = await client("Big", 20000);
    await log(ws.owner, ws.projectId, 60);
    await log(ws.owner, big.projectId, 90);
    await run((tx) =>
      tx.insert(expenses).values({
        workspaceId: ws.id,
        userId: ws.owner,
        projectId: ws.projectId,
        spentOn: "2026-12-02",
        description: "Fonts",
        amountCents: 2500,
      }),
    );
    const rows = await list();
    expect(rows.map((row) => [row.clientName, row.readyCents, row.canDraft])).toEqual([
      ["Big", 30000, true],
      ["Test workspace client", 12500, true],
    ]);
    const unbilled = await run((tx) => unbilledByClient(tx, ws.id));
    expect(rows.map((row) => row.readyCents)).toEqual(unbilled.map((row) => row.cents));
  });

  test("lists a client with only waiting hours, with nothing ready and whose they are", async () => {
    const { ws, log, teammate, list } = await setUp();
    const sam = await teammate("Sam Whitlow");
    await log(sam, ws.projectId, 180, "2026-12-04");
    await log(sam, ws.projectId, 120, "2026-11-25");
    expect(await list()).toMatchObject([
      {
        readyCents: 0,
        canDraft: false,
        noRateMinutes: 0,
        waiting: [{ userId: sam, name: "Sam Whitlow", minutes: 300, week: "2026-11-23" }],
      },
    ]);
  });

  test("counts the billable time that has no rate", async () => {
    const { ws, client, log, list } = await setUp();
    const free = await client("Free", 0);
    await log(ws.owner, free.projectId, 135);
    expect(await list()).toMatchObject([{ clientName: "Free", readyCents: 0, canDraft: true, noRateMinutes: 135 }]);
  });

  test("names the projects past their budget", async () => {
    const { ws, run, log, list } = await setUp();
    await run((tx) => tx.update(projects).set({ budgetMinutes: 60 }).where(eq(projects.id, ws.projectId)));
    await log(ws.owner, ws.projectId, 60);
    expect((await list())[0]?.overBudget).toEqual([]);
    await log(ws.owner, ws.projectId, 30);
    expect((await list())[0]?.overBudget).toEqual([
      { projectId: ws.projectId, projectName: "Project", used: "1:30", budget: "1:00" },
    ]);
  });

  test("a monthly budget counts only this month, and one in dollars what is charged", async () => {
    const { ws, run, log, list } = await setUp();
    const change = (terms: Partial<typeof projects.$inferInsert>) =>
      run((tx) => tx.update(projects).set(terms).where(eq(projects.id, ws.projectId)));
    const over = async () => (await list())[0]?.overBudget.map(({ used, budget }) => `${used} of ${budget}`);
    await change({ budgetMinutes: 60, budgetEvery: "month" });
    await log(ws.owner, ws.projectId, 600, "2026-11-04");
    expect(await over()).toEqual([]);
    await log(ws.owner, ws.projectId, 90, new Date().toISOString().slice(0, 10));
    expect(await over()).toEqual(["1:30 of 1:00 a month"]);
    await change({ budgetMinutes: null, budgetCents: 100_000, budgetEvery: "once" });
    expect(await over()).toEqual(["$1,150 of $1,000"]);
  });

  test("leaves out clients whose work is all on an invoice", async () => {
    const { ws, owner, run, log, list } = await setUp();
    await log(ws.owner, ws.projectId, 60);
    await run((tx) => draftAll(tx, owner, [ws.clientId], NOW));
    expect(await list()).toEqual([]);
  });
});

describe("drafting everyone", () => {
  test("makes a draft for each client given and says how many", async () => {
    const { ws, owner, run, client, log, drafts } = await setUp();
    const other = await client("Other", 5000);
    await log(ws.owner, ws.projectId, 60);
    await log(ws.owner, other.projectId, 60);
    expect(await run((tx) => draftAll(tx, owner, [ws.clientId, other.clientId, ws.clientId], NOW))).toBe(2);
    expect((await drafts()).map((invoice) => invoice.clientId).sort()).toEqual([ws.clientId, other.clientId].sort());
  });

  test("one client that can't be billed stops the lot", async () => {
    const { ws, owner, run, client, log, drafts } = await setUp();
    const empty = await client("Empty", 5000);
    await log(ws.owner, ws.projectId, 60);
    for (const order of [
      [ws.clientId, empty.clientId],
      [empty.clientId, ws.clientId],
    ]) {
      await expect(run((tx) => draftAll(tx, owner, order, NOW))).rejects.toThrow("nothing to bill Empty");
    }
    expect(await drafts()).toEqual([]);
  });

  test("refuses a team member", async () => {
    const { ws, owner, log, teammate, drafts } = await setUp();
    await log(ws.owner, ws.projectId, 60);
    const userId = await teammate("Sam Whitlow");
    const member = { ...owner, userId, role: "member" as const, canManage: false };
    const attempt = d.as(userId, (tx) => draftAll(tx, member, [ws.clientId], NOW));
    expect(await attempt.catch(messageFrom)).toBe("Only an owner or a manager can draft invoices.");
    expect(await drafts()).toEqual([]);
  });
});
