import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { first, ownerOf, testDatabase } from "@test/database";
import { billedTime, clients, invoices, projects, tasks, timeEntries } from "@/db/schema";
import { readView, type LogView } from "@/domain/log-view";
import { logCsv } from "./log-csv";
import type { Member } from "./member";
import { logChoices, logDays, logPicture, logRows, logTotals, onlyKnown } from "./time-log";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const TODAY = "2026-12-09";

/** An owner with three pieces of time over two clients, one of them on an invoice, and a member with one. */
async function setUp() {
  const ws = await d.workspace();
  const owner = ownerOf(ws);
  const samId = await d.join(ws.id, "member");
  const sam: Member = { ...owner, userId: samId, role: "member", canManage: false };
  const made = await d.as(ws.owner, async (tx) => {
    const here = { workspaceId: ws.id };
    const client = first(
      await tx
        .insert(clients)
        .values({ ...here, name: "Harbor Dental", rateCents: 12000 })
        .returning(),
    );
    const project = first(
      await tx
        .insert(projects)
        .values({ ...here, clientId: client.id, name: "Booking" })
        .returning(),
    );
    const task = first(
      await tx
        .insert(tasks)
        .values({ ...here, projectId: project.id, name: "Confirmation email" })
        .returning(),
    );
    const time = { ...here, userId: ws.owner, projectId: ws.projectId, sourceLabel: "Typed by you" };
    const entries = await tx
      .insert(timeEntries)
      .values([
        { ...time, workDate: "2026-12-08", minutes: 60, note: "50% of the menu" },
        { ...time, workDate: "2026-12-08", minutes: 30, note: "Lunch", billable: false },
        { ...time, workDate: "2026-10-05", minutes: 90, note: "Old", projectId: project.id, taskId: task.id },
      ])
      .returning();
    const invoice = first(
      await tx
        .insert(invoices)
        .values({
          ...here,
          clientId: client.id,
          number: "INV-1",
          currency: "USD",
          issueDate: "2026-12-01",
          dueDate: "2026-12-31",
        })
        .returning(),
    );
    return { client, project, task, entries, invoice };
  });
  const old = first(made.entries.filter((entry) => entry.note === "Old"));
  await d.asServer((tx) =>
    tx.insert(billedTime).values({ workspaceId: ws.id, invoiceId: made.invoice.id, timeEntryId: old.id }),
  );
  await d.as(samId, (tx) =>
    tx.insert(timeEntries).values({
      workspaceId: ws.id,
      userId: samId,
      projectId: ws.projectId,
      workDate: TODAY,
      minutes: 45,
      note: "=1+1",
      sourceLabel: "Typed by you",
    }),
  );
  return { ws, owner, sam, ...made };
}

const see = (params: Record<string, string>, who: Member): LogView => readView(params, TODAY, who.canManage);
const notes = async (who: Member, params: Record<string, string>) =>
  (await d.as(who.userId, (tx) => logRows(tx, who, see(params, who)))).map((row) => row.block.note);

describe("what the log shows", () => {
  test("the last two weeks, unless something else is asked for", async () => {
    const { owner, client, project, task, sam } = await setUp();
    expect(await notes(owner, {})).toEqual(expect.arrayContaining(["50% of the menu", "Lunch", "=1+1"]));
    expect(await notes(owner, {})).not.toContain("Old");
    const narrow: Record<string, string>[] = [
      { client: client.id },
      { project: project.id },
      { task: task.id },
      { show: "billed" },
    ];
    for (const params of narrow) {
      expect(await notes(owner, params)).toEqual(["Old"]);
    }
    expect(await notes(owner, { person: sam.userId })).toEqual(["=1+1"]);
    expect(await notes(owner, { from: "2026-12-09" })).toEqual(["=1+1"]);
    expect(await notes(owner, { show: "unbillable" })).toEqual(["Lunch"]);
  });

  test("words are looked for in the note, the task and the client, and mean only themselves", async () => {
    const { owner } = await setUp();
    expect(await notes(owner, { find: "confirmation harbor" })).toEqual(["Old"]);
    expect(await notes(owner, { find: "50%" })).toEqual(["50% of the menu"]);
    expect(await notes(owner, { find: "_" })).toEqual([]);
  });

  test("a client, task or person from somewhere else is left out", async () => {
    const { owner, client, task, project } = await setUp();
    const other = await setUp();
    const known = async (view: LogView) =>
      d.as(owner.userId, async (tx) => onlyKnown(view, await logChoices(tx, owner)));
    expect(await known(see({ client: other.client.id, person: other.owner.userId }, owner))).toMatchObject({
      client: null,
      person: null,
    });
    expect(await known(see({ client: client.id, project: project.id, task: task.id }, owner))).toMatchObject({
      client: client.id,
      project: project.id,
      task: task.id,
    });
    expect(await known(see({ project: owner.workspaceId, task: task.id }, owner))).toMatchObject({ project: null });
  });

  test("long logs load in whole days", async () => {
    const { owner } = await setUp();
    const load = (atLeast: number) =>
      d.as(owner.userId, (tx) => logDays(tx, owner, see({ days: "all" }, owner), atLeast));
    const some = await load(2);
    expect(some.days.map((day) => [day.date, day.rows.length, day.minutes])).toEqual([
      ["2026-12-09", 1, 45],
      ["2026-12-08", 2, 90],
    ]);
    expect(some.more).toBe(true);
    const all = await load(4);
    expect([all.days.length, all.more]).toEqual([3, false]);
  });
});

describe("sums", () => {
  test("are of everything the view shows, and the counts ignore which kind is shown", async () => {
    const { owner } = await setUp();
    const totals = await d.as(owner.userId, (tx) => logTotals(tx, owner, see({ days: "all", show: "billed" }, owner)));
    expect(totals).toMatchObject({ entries: 1, minutes: 90, cents: 18000, unbilledCents: 0 });
    expect(totals.counts).toMatchObject({ all: 4, billed: 1, unbillable: 1, billable: 3 });
  });

  test("the picture adds up each client's week", async () => {
    const { owner, client } = await setUp();
    const shares = await d.as(owner.userId, (tx) => logPicture(tx, owner, see({}, owner), "2026-09-14"));
    expect(shares).toHaveLength(2);
    expect(shares).toContainEqual(
      expect.objectContaining({ monday: "2026-10-05", clientId: client.id, minutes: 90, cents: 18000 }),
    );
  });
});

describe("what a member sees", () => {
  test("is their own hours, with no rate, amount or bill anywhere", async () => {
    const { sam, owner } = await setUp();
    const view = see({ days: "all", person: owner.userId }, sam);
    const seen = await d.as(sam.userId, async (tx) => ({
      rows: await logRows(tx, sam, view),
      totals: await logTotals(tx, sam, view),
      picture: await logPicture(tx, sam, view, "2026-09-14"),
      choices: await logChoices(tx, sam),
    }));
    expect(seen.rows.map((row) => row.block.note)).toEqual(["=1+1"]);
    expect(seen.rows[0]?.block.rateCents).toBe(0);
    expect(seen.totals).toMatchObject({ entries: 1, cents: 0, unbilledCents: 0 });
    expect(seen.picture.map((share) => share.cents)).toEqual([0]);
    expect(seen.choices.people).toEqual([]);
    const csv = logCsv(seen.rows, sam);
    expect(csv).not.toMatch(/Rate|Amount|charged/);
  });
});

test("the file has every entry, and a note that looks like a formula stays text", async () => {
  const { owner } = await setUp();
  const rows = await d.as(owner.userId, (tx) => logRows(tx, owner, see({ days: "all" }, owner)));
  const lines = logCsv(rows, owner).trim().split(/\r?\n/);
  expect(lines).toHaveLength(5);
  expect(lines[0]).toContain("Amount (USD)");
  expect(lines[1]).toContain("'=1+1");
  expect(lines[1]).toContain("75.00");
});
