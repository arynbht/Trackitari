import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, test } from "vitest";
import { readView, type LogView } from "@/domain/log-view";
import type { Store } from "./db";
import { logCsv } from "./log-csv";
import { memoryStore } from "./memory";
import { clients, invoiceLines, invoices, projects, tasks, timeEntries } from "./schema";
import { logChoices, logDays, logPicture, logRows, logTotals, onlyKnown } from "./time-log";

const TODAY = "2026-12-09";
const ME = { timezone: "America/New_York", currency: "USD" };

let store: Store;
let made: { client: string; project: string; task: string; other: string };

/** Four pieces of time over two clients. */
beforeEach(async () => {
  ({ store } = await memoryStore());
  made = await store.write(async (tx) => {
    const [harbor] = await tx.insert(clients).values({ name: "Harbor Dental", rateCents: 12_000 }).returning();
    const [booking] = await tx.insert(projects).values({ clientId: harbor!.id, name: "Booking" }).returning();
    const [task] = await tx.insert(tasks).values({ projectId: booking!.id, name: "Confirmation email" }).returning();
    const [marsh] = await tx.insert(clients).values({ name: "Marsh Bakery", rateCents: 10_000 }).returning();
    const [menu] = await tx.insert(projects).values({ clientId: marsh!.id, name: "Menu" }).returning();
    const time = { projectId: menu!.id, sourceLabel: "Typed by you" };
    await tx.insert(timeEntries).values([
      { ...time, workDate: "2026-12-08", minutes: 60, note: "50% of the menu" },
      { ...time, workDate: "2026-12-08", minutes: 30, note: "Lunch", billable: false },
      { ...time, workDate: "2026-10-05", minutes: 90, note: "Old", projectId: booking!.id, taskId: task!.id },
      { ...time, workDate: TODAY, minutes: 45, note: "=1+1", source: "timer" },
    ]);
    return { client: harbor!.id, project: booking!.id, task: task!.id, other: menu!.id };
  });
});

const see = (params: Record<string, string>): LogView => readView(params, TODAY);
const notes = async (params: Record<string, string>) =>
  (await store.read((tx) => logRows(tx, ME, see(params)))).map((row) => row.block.note);

describe("what the log shows", () => {
  test("the last two weeks, unless something else is asked for", async () => {
    expect((await notes({})).sort()).toEqual(["50% of the menu", "=1+1", "Lunch"]);
    const { client, project, task } = made;
    const narrow: Record<string, string>[] = [{ client }, { project }, { task }];
    for (const params of narrow) expect(await notes(params)).toEqual(["Old"]);
    expect(await notes({ from: TODAY })).toEqual(["=1+1"]);
    expect(await notes({ show: "unbillable" })).toEqual(["Lunch"]);
    expect(await notes({ show: "typed" })).not.toContain("=1+1");
  });

  test("words are looked for in the note, the task and the client, and mean only themselves", async () => {
    expect(await notes({ find: "confirmation harbor" })).toEqual(["Old"]);
    expect(await notes({ find: "50%" })).toEqual(["50% of the menu"]);
    expect(await notes({ find: "_" })).toEqual([]);
  });

  test("a client, project or task that isn't there, or doesn't go together, is left out", async () => {
    const known = (view: LogView) => store.read(async (tx) => onlyKnown(view, await logChoices(tx)));
    const { client, project, task, other } = made;
    expect(await known(see({ client: "00000000-0000-4000-8000-0000000000aa" }))).toMatchObject({ client: null });
    expect(await known(see({ client, project, task }))).toMatchObject({ client, project, task });
    expect(await known(see({ project: other, task }))).toMatchObject({ project: other, task: null });
  });

  test("long logs load in whole days", async () => {
    const load = (atLeast: number) => store.read((tx) => logDays(tx, ME, see({ days: "all" }), atLeast));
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

/** Puts the time noted `note` on a draft, which can then be given its number, and canceled. */
async function invoiceFor(note: string, { issued = false, canceled = false } = {}) {
  await store.write(async (tx) => {
    const [entry] = await tx.select().from(timeEntries).where(eq(timeEntries.note, note));
    const [project] = await tx.select().from(projects).where(eq(projects.id, entry!.projectId));
    const [invoice] = await tx
      .insert(invoices)
      .values({ clientId: project!.clientId, currency: "USD", termsDays: 14 })
      .returning();
    await tx
      .insert(invoiceLines)
      .values({ invoiceId: invoice!.id, position: 1, timeEntryId: entry!.id, amountCents: 10_000 });
    const theInvoice = eq(invoices.id, invoice!.id);
    const issuedAt = new Date("2026-12-09T12:00:00Z");
    if (issued) {
      await tx
        .update(invoices)
        .set({ number: 1001, issueDate: TODAY, dueDate: "2026-12-23", issuedAt })
        .where(theInvoice);
    }
    if (canceled) await tx.update(invoices).set({ voidedAt: issuedAt }).where(theInvoice);
  });
}

describe("what has been billed", () => {
  const menuHour = async () =>
    (await store.read((tx) => logRows(tx, ME, see({})))).find((row) => row.block.note === "50% of the menu")!;

  test("an hour on a numbered invoice is on an invoice, in the log and in the file", async () => {
    await invoiceFor("50% of the menu", { issued: true });
    const row = await menuHour();
    expect(row).toMatchObject({ state: "billed", block: { billed: true } });
    expect(logCsv([row], "USD")).toContain("On an invoice");
  });

  test.each([
    ["a draft", {}],
    ["a canceled invoice", { issued: true, canceled: true }],
  ])("an hour on %s is still not billed", async (_what, how) => {
    await invoiceFor("50% of the menu", how);
    expect(await menuHour()).toMatchObject({ state: "unbilled", block: { billed: false } });
  });

  test("the log narrows to billed or to not billed, and counts both", async () => {
    await invoiceFor("50% of the menu", { issued: true });
    expect(await notes({ show: "billed" })).toEqual(["50% of the menu"]);
    expect((await notes({ show: "unbilled" })).sort()).toEqual(["=1+1", "Old"]);
    const totals = await store.read((tx) => logTotals(tx, see({ show: "billed" })));
    expect(totals).toMatchObject({ entries: 1, minutes: 60, unbilledCents: 0 });
    expect(totals.counts).toMatchObject({ all: 4, billed: 1, unbilled: 2 });
  });
});

describe("sums", () => {
  test("are of everything the view shows, and the counts ignore which kind is shown", async () => {
    const totals = await store.read((tx) => logTotals(tx, see({ days: "all", show: "billable" })));
    expect(totals).toMatchObject({ entries: 3, minutes: 195, cents: 35_500, unbilledCents: 35_500 });
    expect(totals.counts).toEqual({ all: 4, typed: 3, unbillable: 1, billable: 3, billed: 0, unbilled: 3 });
  });

  test("the picture adds up each client's week, which starts on Monday", async () => {
    await store.write((tx) =>
      tx.insert(timeEntries).values({ projectId: made.project, workDate: "2026-10-11", minutes: 30 }),
    );
    const shares = await store.read((tx) => logPicture(tx, see({}), "2026-09-14"));
    expect(shares).toHaveLength(2);
    expect(shares).toContainEqual(
      expect.objectContaining({ monday: "2026-10-05", clientId: made.client, minutes: 120, cents: 24_000 }),
    );
  });
});

test("the file has every entry, and a note that looks like a formula stays text", async () => {
  const rows = await store.read((tx) => logRows(tx, ME, see({ days: "all" })));
  const lines = logCsv(rows, "USD").trim().split(/\r?\n/);
  expect(lines).toHaveLength(5);
  expect(lines[0]).toContain("Amount (USD)");
  expect(lines[1]).toContain("'=1+1");
  expect(lines[1]).toContain("75.00");
});
