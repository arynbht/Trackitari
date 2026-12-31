import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { first, ownerOf, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { expenses, workspaces } from "@/db/schema";
import { messageFrom } from "./action";
import { invoiceForMember } from "./document";
import { deleteExpense, listExpenses, mileRateOf, saveExpense, type ExpenseInput } from "./expenses";
import { draftInvoice, sendInvoice, voidInvoice } from "./invoices";
import type { Member } from "./member";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());
afterEach(() => {
  vi.useRealTimers();
});

const NOW = new Date("2026-12-09T15:00:00Z");

async function setUp() {
  const ws = await d.workspace();
  const owner = ownerOf(ws);
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);

  const train: ExpenseInput = {
    id: null,
    projectId: ws.projectId,
    day: "2026-03-04",
    description: "Train to the client",
    amountCents: 4500,
    billable: true,
  };
  const save = (change: Partial<ExpenseInput> = {}, who: Member = owner) =>
    d.as(who.userId, (tx) => saveExpense(tx, who, { ...train, ...change }));
  const remove = (id: string, who: Member = owner) => d.as(who.userId, (tx) => deleteExpense(tx, who, id));
  const list = () => run((tx) => listExpenses(tx, owner));
  const draft = () => run((tx) => draftInvoice(tx, owner, ws.clientId, NOW));
  const send = (id: string) => run((tx) => sendInvoice(tx, owner, id, NOW));
  const cancel = (id: string) => run((tx) => voidInvoice(tx, owner, id, "Wrong", NOW));

  return { ws, owner, run, save, remove, list, draft, send, cancel };
}

async function refused(work: Promise<unknown>): Promise<string | null> {
  try {
    await work;
  } catch (error) {
    return messageFrom(error);
  }
  throw new Error("Expected a refusal, and it went through.");
}

describe("the list of expenses", () => {
  test("says what was spent, for whom, and whether it is on an invoice, newest first", async () => {
    const { ws, save, list } = await setUp();
    const older = await save();
    const newer = await save({ day: "2026-04-01", description: "Domain", amountCents: 1200, billable: false });

    const rows = await list();
    expect(rows.map((row) => row.id)).toEqual([newer, older]);
    expect(rows[1]).toEqual({
      id: older,
      day: "2026-03-04",
      description: "Train to the client",
      amountCents: 4500,
      billable: true,
      projectId: ws.projectId,
      projectName: "Project",
      clientName: "Test workspace client",
      color: expect.any(String),
      invoice: null,
      receipt: null,
      milesTenths: null,
      mileRateTenths: null,
    });
    expect(rows[0]).toMatchObject({ billable: false, amountCents: 1200 });
  });

  test("names the invoice an expense is on, a draft having no number yet", async () => {
    const { save, list, draft, send } = await setUp();
    await save();
    const invoiceId = await draft();
    expect(first(await list()).invoice).toEqual({ id: invoiceId, number: null });

    const number = await send(invoiceId);
    expect(first(await list()).invoice).toEqual({ id: invoiceId, number });
  });

  test("keeps another workspace's expenses out", async () => {
    const mine = await setUp();
    const theirs = await setUp();
    await theirs.save();
    expect(await mine.list()).toEqual([]);
  });
});

describe("writing down an expense", () => {
  test("can be changed, and removed", async () => {
    const { save, remove, list } = await setUp();
    const id = await save();

    expect(await save({ id, amountCents: 5000, description: "Train, return", billable: false })).toBe(id);
    expect(await list()).toMatchObject([{ id, amountCents: 5000, description: "Train, return", billable: false }]);

    await remove(id);
    expect(await list()).toEqual([]);
  });

  test("is refused for a day that hasn't come yet where the person is", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-09T23:00:00Z"));
    const { owner, save, list } = await setUp();
    const future = "That day hasn't come yet. Choose today or an earlier day.";

    expect(await refused(save({ day: "2026-12-10" }))).toBe(future);
    const id = await save();
    expect(await refused(save({ id, day: "2026-12-10" }))).toBe(future);
    expect(await list()).toMatchObject([{ day: "2026-03-04" }]);

    await save({ day: "2026-12-10" }, { ...owner, timezone: "Pacific/Auckland" });
    expect(await list()).toHaveLength(2);
  });

  test("on a sent invoice, can't be changed or removed", async () => {
    const { save, remove, list, draft, send } = await setUp();
    const id = await save();
    const number = await send(await draft());

    expect(await refused(save({ id, amountCents: 1 }))).toBe(
      `This expense is on ${number}, so it can't be changed. Void that invoice first.`,
    );
    expect(await refused(remove(id))).toBe(
      `This expense is on ${number}, so it can't be deleted. Void that invoice first.`,
    );
    expect(await list()).toMatchObject([{ id, amountCents: 4500 }]);
  });

  test("on a draft, can't be changed or removed until it is taken off", async () => {
    const { save, remove, draft } = await setUp();
    const id = await save();
    await draft();

    const draftName = "the draft invoice for Test workspace client";
    expect(await refused(save({ id }))).toBe(
      `This expense is on ${draftName}, so it can't be changed. Take it off the draft first.`,
    );
    expect(await refused(remove(id))).toBe(
      `This expense is on ${draftName}, so it can't be deleted. Take it off the draft first.`,
    );
  });

  test("from a void invoice can be changed, but stays on record", async () => {
    const { save, remove, list, draft, send, cancel } = await setUp();
    const id = await save();
    const invoiceId = await draft();
    const number = await send(invoiceId);
    await cancel(invoiceId);

    expect(await refused(remove(id))).toBe(
      `This expense was on ${number}, which is void, so it stays on record. You can mark it not billable.`,
    );
    await save({ id, billable: false });
    expect(await list()).toMatchObject([{ id, billable: false, invoice: null }]);
  });

  test("is for owners and managers, who can see what has been invoiced", async () => {
    const { ws, owner, save, remove, list, draft } = await setUp();
    const userId = await d.join(ws.id, "member");
    const member: Member = { ...owner, userId, role: "member", canManage: false };
    const theirs = first(
      await d.as(userId, (tx) =>
        tx
          .insert(expenses)
          .values({
            workspaceId: ws.id,
            userId,
            projectId: ws.projectId,
            spentOn: "2026-03-04",
            description: "Parking",
            amountCents: 900,
          })
          .returning({ id: expenses.id }),
      ),
    );
    await draft();
    const no = "Only owners and managers can record expenses.";

    expect(await refused(save({ id: theirs.id, amountCents: 1 }, member))).toBe(no);
    expect(await refused(remove(theirs.id, member))).toBe(no);
    expect(await refused(save({}, member))).toBe(no);
    expect(await list()).toMatchObject([{ amountCents: 900 }]);
  });

  test("never reaches another workspace's expense or project", async () => {
    const mine = await setUp();
    const theirs = await setUp();
    const id = await theirs.save();
    const gone = "That expense isn't there any more. Reload the page.";

    expect(await refused(mine.save({ id }))).toBe(gone);
    expect(await refused(mine.remove(id))).toBe(gone);
    await expect(mine.save({ projectId: theirs.ws.projectId })).rejects.toThrow();
    expect(await theirs.list()).toMatchObject([{ id, amountCents: 4500 }]);
  });
});

describe("miles", () => {
  const drove = (tenths: number, rateTenths: number | null = null) => ({
    amountCents: undefined,
    miles: { tenths, rateTenths },
  });
  const setRate = (ws: { id: string }, rate: number | null) =>
    d.db.update(workspaces).set({ mileRateTenths: rate }).where(eq(workspaces.id, ws.id));

  test("cost the workspace's rate, and both are kept", async () => {
    const { ws, owner, run, save, list } = await setUp();
    await setRate(ws, 700);
    expect(await run((tx) => mileRateOf(tx, owner))).toBe(700);
    // A rate that is sent along doesn't get past the workspace's own.
    await save(drove(124, 9000));
    expect(await list()).toMatchObject([{ amountCents: 868, milesTenths: 124, mileRateTenths: 700 }]);
  });

  test("keep the rate they were driven at when the workspace's changes", async () => {
    const { ws, save, list } = await setUp();
    await setRate(ws, 700);
    const id = await save(drove(100));
    await setRate(ws, 1000);
    await save({ id, ...drove(200) });
    expect(await list()).toMatchObject([{ amountCents: 1400, mileRateTenths: 700 }]);
    await save({ id, amountCents: 1500 });
    expect(await list()).toMatchObject([{ amountCents: 1500, milesTenths: null, mileRateTenths: null }]);
  });

  test("need a rate when the workspace has none", async () => {
    const { save, list } = await setUp();
    expect(await refused(save(drove(124)))).toBe("Enter what a mile is paid at, such as 0.70.");
    await save(drove(124, 725));
    expect(await list()).toMatchObject([{ amountCents: 899, mileRateTenths: 725 }]);
    expect(await refused(save({ amountCents: undefined }))).toMatch(/what you spent/);
  });

  test("are said on the invoice", async () => {
    const { owner, run, save, draft } = await setUp();
    await save(drove(124, 700));
    const id = await draft();
    const found = await run((tx) => invoiceForMember(tx, owner, id));
    expect(found?.document.lines).toMatchObject([
      { description: "Train to the client, 12.4 miles at $0.70 a mile", amountCents: 868 },
    ]);
  });
});
