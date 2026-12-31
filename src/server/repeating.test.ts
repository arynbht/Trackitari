import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { asc, eq } from "drizzle-orm";
import { first, ownerOf, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { clients, invoiceLines, invoices, recurringInvoices } from "@/db/schema";
import { messageFrom } from "./action";
import { sendInvoice } from "./invoices";
import {
  billRepeating,
  listRepeating,
  pauseRepeating,
  resumeRepeating,
  saveRepeating,
  type RepeatingInput,
} from "./repeating";

const clock = vi.hoisted(() => ({ today: "" }));
vi.mock("./clock", () => ({ now: () => new Date(`${clock.today}T12:00:00Z`) }));

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());
beforeEach(() => {
  clock.today = "2026-12-09";
});

async function setUp() {
  const ws = await d.workspace();
  const member = ownerOf(ws);
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);
  const input: RepeatingInput = {
    id: null,
    clientId: ws.clientId,
    description: "Hosting",
    amountCents: 45000,
    every: "month",
    dayOfMonth: 1,
  };
  const save = (changes: Partial<RepeatingInput> = {}) =>
    run((tx) => saveRepeating(tx, member, { ...input, ...changes } as RepeatingInput));
  const stored = async (id: string) =>
    first(await run((tx) => tx.select().from(recurringInvoices).where(eq(recurringInvoices.id, id))));
  const pause = (id: string) => run((tx) => pauseRepeating(tx, member, id));
  const resume = (id: string) => run((tx) => resumeRepeating(tx, member, id));
  /** The nightly job runs as the server, with nobody signed in. */
  const bill = (id: string, today: string) => d.asServer((tx) => billRepeating(tx, id, today));
  const drafts = () => run((tx) => tx.select().from(invoices).where(eq(invoices.clientId, ws.clientId)));
  const linesOf = (invoiceId: string) =>
    run((tx) =>
      tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, invoiceId)).orderBy(asc(invoiceLines.position)),
    );
  return { ws, member, run, save, stored, pause, resume, bill, drafts, linesOf };
}

describe("setting up a repeating bill", () => {
  test.each([
    ["2026-12-09", 15, "2026-12-15"],
    ["2026-12-09", 9, "2026-12-09"],
    ["2026-12-09", 1, "2027-01-01"],
    ["2027-01-29", 28, "2027-02-28"],
  ])("a new one made on %s for day %i is next due on %s", async (today, dayOfMonth, due) => {
    clock.today = today;
    const { save, stored } = await setUp();
    expect((await stored(await save({ dayOfMonth }))).nextOn).toBe(due);
  });

  test("it can be changed, and the month it is due in stays", async () => {
    const { save, stored } = await setUp();
    const id = await save();
    await save({ id, description: "Care plan", amountCents: 50000 });
    expect(await stored(id)).toMatchObject({ description: "Care plan", amountCents: 50000, nextOn: "2027-01-01" });
    await save({ id, dayOfMonth: 20 });
    expect(await stored(id)).toMatchObject({ dayOfMonth: 20, nextOn: "2027-01-20" });
  });

  test("the list shows each one with its client", async () => {
    const { save, run, member, ws } = await setUp();
    const id = await save();
    expect(await run((tx) => listRepeating(tx, member))).toEqual([
      {
        id,
        clientId: ws.clientId,
        clientName: "Test workspace client",
        color: "sun",
        description: "Hosting",
        amountCents: 45000,
        every: "month",
        dayOfMonth: 1,
        nextOn: "2027-01-01",
        paused: false,
      },
    ]);
  });

  test("a member can't add, change, pause or see one", async () => {
    const { ws, save, stored } = await setUp();
    const id = await save();
    const userId = await d.join(ws.id, "member");
    const member = { ...ownerOf(ws), userId, role: "member" as const, canManage: false };
    const attempt = (work: (tx: Db) => Promise<unknown>) =>
      d.as(userId, work).then(
        () => "done",
        (error: unknown) => messageFrom(error),
      );
    const input: RepeatingInput = {
      id: null,
      clientId: ws.clientId,
      description: "Mine",
      amountCents: 100,
      every: "month",
      dayOfMonth: 1,
    };
    expect(await attempt((tx) => saveRepeating(tx, member, input))).toBe("You don't have access to do that.");
    expect(await attempt((tx) => saveRepeating(tx, member, { ...input, id }))).toMatch(/isn't there/);
    expect(await attempt((tx) => pauseRepeating(tx, member, id))).toMatch(/isn't there/);
    expect(await d.as(userId, (tx) => listRepeating(tx, member))).toEqual([]);
    expect(await stored(id)).toMatchObject({ description: "Hosting", pausedAt: null });
  });
});

describe("billing one", () => {
  test("nothing happens before the day, and on the day one line goes on a new draft", async () => {
    const { save, stored, bill, drafts, linesOf } = await setUp();
    const id = await save();
    expect(await bill(id, "2026-12-31")).toBeNull();
    expect(await drafts()).toEqual([]);

    const invoiceId = await bill(id, "2027-01-01");
    expect(await drafts()).toMatchObject([
      { id: invoiceId, issueDate: "2027-01-01", dueDate: "2027-01-31", sentAt: null, currency: "USD" },
    ]);
    expect(await linesOf(invoiceId!)).toMatchObject([
      { position: 1, description: "Hosting, January 2027", amountCents: 45000, minutes: null },
    ]);
    expect((await stored(id)).nextOn).toBe("2027-02-01");
  });

  test("running it twice on the same day bills once", async () => {
    const { save, bill, drafts, linesOf } = await setUp();
    const id = await save();
    const invoiceId = await bill(id, "2027-01-01");
    expect(await bill(id, "2027-01-01")).toBeNull();
    expect(await drafts()).toHaveLength(1);
    expect(await linesOf(invoiceId!)).toHaveLength(1);
  });

  test("a client's open draft gets the line, after what is already on it", async () => {
    const { save, bill, drafts, linesOf } = await setUp();
    const hosting = await save();
    const care = await save({ description: "Care plan", amountCents: 100 });
    const invoiceId = await bill(hosting, "2027-01-01");
    expect(await bill(care, "2027-01-01")).toBe(invoiceId);
    expect(await drafts()).toHaveLength(1);
    expect((await linesOf(invoiceId!)).map((line) => [line.position, line.description])).toEqual([
      [1, "Hosting, January 2027"],
      [2, "Care plan, January 2027"],
    ]);
  });

  test("once an invoice is sent, the next month goes on a new draft", async () => {
    const { save, bill, run, member, drafts } = await setUp();
    const id = await save();
    const january = await bill(id, "2027-01-01");
    await run((tx) => sendInvoice(tx, member, january!, new Date("2027-01-02T12:00:00Z")));
    const february = await bill(id, "2027-02-01");
    expect(february).not.toBe(january);
    expect(await drafts()).toHaveLength(2);
  });

  test("the draft uses the client's own days to pay", async () => {
    const { ws, save, bill, run, drafts } = await setUp();
    await run((tx) => tx.update(clients).set({ paymentTermsDays: 7 }).where(eq(clients.id, ws.clientId)));
    await bill(await save(), "2027-01-01");
    expect(await drafts()).toMatchObject([{ dueDate: "2027-01-08" }]);
  });

  test("three missed months are billed one at a time, each saying its month", async () => {
    clock.today = "2026-10-01";
    const { save, stored, bill, linesOf } = await setUp();
    const id = await save();
    const invoiceId = await bill(id, "2026-12-09");
    await bill(id, "2026-12-09");
    await bill(id, "2026-12-09");
    expect(await bill(id, "2026-12-09")).toBeNull();
    expect((await linesOf(invoiceId!)).map((line) => line.description)).toEqual([
      "Hosting, October 2026",
      "Hosting, November 2026",
      "Hosting, December 2026",
    ]);
    expect((await stored(id)).nextOn).toBe("2027-01-01");
  });
});

describe("a bill that isn't monthly", () => {
  test.each([
    ["week", "2026-12-30", null, ["2027-01-06", "2027-01-13"], "Hosting, week of December 30, 2026"],
    ["quarter", "2026-12-28", 28, ["2027-03-28", "2027-06-28"], "Hosting, December 2026 to February 2027"],
    ["year", "2027-02-28", 28, ["2028-02-28", "2029-02-28"], "Hosting, February 2027 to January 2028"],
  ] as const)("every %s goes on from its own date", async (every, nextOn, dayOfMonth, next, line) => {
    const { save, stored, bill, linesOf } = await setUp();
    const id = await save({ every, nextOn });
    expect(await stored(id)).toMatchObject({ every, nextOn, dayOfMonth });

    const invoiceId = await bill(id, nextOn);
    expect(first(await linesOf(invoiceId!)).description).toBe(line);
    expect((await stored(id)).nextOn).toBe(next[0]);
    await bill(id, next[0]);
    expect((await stored(id)).nextOn).toBe(next[1]);
  });

  test("it can't start on a day some months don't have, or in the past", async () => {
    const { save } = await setUp();
    const refused = (changes: Partial<RepeatingInput>) =>
      save(changes).then(
        () => "saved",
        (error: unknown) => messageFrom(error),
      );
    expect(await refused({ every: "year", nextOn: "2028-02-29" })).toMatch(/1 to 28/);
    expect(await refused({ every: "week", nextOn: "2026-12-08" })).toBe(
      "Choose today or a later day for the next bill.",
    );
    expect(await refused({ every: "week", nextOn: "2028-02-29" })).toBe("saved");
  });

  test("a monthly one can become weekly and go back", async () => {
    const { save, stored } = await setUp();
    const id = await save();
    await save({ id, every: "week", nextOn: "2026-12-14" });
    expect(await stored(id)).toMatchObject({ every: "week", dayOfMonth: null, nextOn: "2026-12-14" });
    await save({ id, every: "month", dayOfMonth: 5 });
    expect(await stored(id)).toMatchObject({ every: "month", dayOfMonth: 5, nextOn: "2027-01-05" });
  });

  test("one that is overdue can still be reworded without moving its date", async () => {
    const { save, stored } = await setUp();
    const id = await save({ every: "week", nextOn: "2026-12-09" });
    clock.today = "2026-12-20";
    await save({ id, every: "week", nextOn: "2026-12-09", description: "Care" });
    expect(await stored(id)).toMatchObject({ description: "Care", nextOn: "2026-12-09" });
  });

  test("resuming goes on in its own steps", async () => {
    const { save, stored, pause, resume } = await setUp();
    const id = await save({ every: "quarter", nextOn: "2027-01-15" });
    await pause(id);
    clock.today = "2027-05-01";
    await resume(id);
    expect((await stored(id)).nextOn).toBe("2027-07-15");
  });
});

describe("pausing and resuming", () => {
  test("a paused one is not billed", async () => {
    const { save, pause, bill, drafts } = await setUp();
    const id = await save();
    await pause(id);
    expect(await bill(id, "2027-03-01")).toBeNull();
    expect(await drafts()).toEqual([]);
  });

  test("resuming never bills the months it was paused", async () => {
    const { save, stored, pause, resume, bill } = await setUp();
    const id = await save();
    await pause(id);
    clock.today = "2027-03-10";
    await resume(id);
    expect(await stored(id)).toMatchObject({ pausedAt: null, nextOn: "2027-04-01" });
    expect(await bill(id, "2027-03-10")).toBeNull();
  });

  test("resuming before the day keeps the day that was coming", async () => {
    const { save, stored, pause, resume } = await setUp();
    const id = await save();
    await pause(id);
    await resume(id);
    expect((await stored(id)).nextOn).toBe("2027-01-01");
  });

  test("resuming one that isn't paused skips nothing", async () => {
    const { save, stored, resume } = await setUp();
    const id = await save();
    clock.today = "2027-03-10";
    await resume(id);
    expect((await stored(id)).nextOn).toBe("2027-01-01");
  });
});

test("a quarter that was billed isn't billed again when the bill turns monthly", async () => {
  clock.today = "2027-01-01";
  const { save, stored, bill } = await setUp();
  const id = await save({ every: "quarter", nextOn: "2027-01-01" } as Partial<RepeatingInput>);
  await bill(id, "2027-01-01");
  clock.today = "2027-01-10";
  await save({ id, every: "month", dayOfMonth: 15 });
  expect(await stored(id)).toMatchObject({ every: "month", dayOfMonth: 15, nextOn: "2027-04-15" });
});
