import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { first, ownerOf, refusal, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { projects, timeEntries } from "@/db/schema";
import { closeList } from "./close";
import { invoiceForMember } from "./document";
import * as billing from "./invoices";
import { billPrice, pricesToBill } from "./invoices-prices";
import { unbilledByClient } from "./unbilled";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const NOW = new Date("2026-12-09T18:47:00Z");

/** A project for $4,000 in all. An hour on it was logged as billable, before it had a price. */
async function setUp() {
  const ws = await d.workspace();
  const member = ownerOf(ws);
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);
  await run(async (tx) => {
    await tx.insert(timeEntries).values({
      workspaceId: ws.id,
      userId: ws.owner,
      projectId: ws.projectId,
      source: "typed",
      workDate: "2026-12-01",
      minutes: 60,
    });
    await tx.update(projects).set({ billable: false, fixedCents: 400_000 }).where(eq(projects.id, ws.projectId));
  });
  const bill = () => run((tx) => billPrice(tx, member, ws.projectId, NOW));
  const waiting = () => run((tx) => pricesToBill(tx, member));
  const read = async (id: string) => (await run((tx) => invoiceForMember(tx, member, id)))!.document;
  return { ws, member, run, bill, waiting, read };
}

describe("a fixed price", () => {
  test("goes on the client's draft once, under the project's name", async () => {
    const { bill, waiting, read } = await setUp();
    expect(await waiting()).toMatchObject([{ projectName: "Project", cents: 400_000 }]);
    const id = await bill();
    expect(await read(id)).toMatchObject({
      status: "draft",
      totalCents: 400_000,
      lines: [{ heading: "Project", description: "Fixed price", amountCents: 400_000, minutes: null }],
    });
    expect(await waiting()).toEqual([]);
    expect(await refusal(bill())).toMatch(/on an invoice already/);
    expect((await read(id)).lines).toHaveLength(1);
  });

  test("is still billed only once when two people press at the same time", async () => {
    const { bill } = await setUp();
    const results = await Promise.allSettled([bill(), bill()]);
    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  test("joins a draft that is already open", async () => {
    const { ws, member, run, bill } = await setUp();
    const open = await run((tx) => billing.draftInvoice(tx, member, ws.clientId, NOW, { emptyIsFine: true }));
    expect(await bill()).toBe(open);
  });

  test("can be billed again after its line, its draft or its invoice is gone", async () => {
    const { member, run, bill, waiting, read } = await setUp();
    const draft = await bill();
    const line = first((await read(draft)).lines);
    await run((tx) => billing.removeLine(tx, member, draft, line.id));
    expect(await waiting()).toHaveLength(1);

    await bill();
    await run((tx) => billing.deleteDraft(tx, member, draft));
    expect(await waiting()).toHaveLength(1);

    const sent = await bill();
    await run((tx) => billing.sendInvoice(tx, member, sent, NOW));
    expect(await waiting()).toEqual([]);
    await run((tx) => billing.voidInvoice(tx, member, sent, "Wrong price", NOW));
    expect(await waiting()).toHaveLength(1);
    expect(await bill()).not.toBe(sent);
  });

  test("is for owners and managers", async () => {
    const { ws, member } = await setUp();
    const userId = await d.join(ws.id, "member");
    const plain = { ...member, userId, role: "member" as const, canManage: false };
    expect(await d.as(userId, (tx) => pricesToBill(tx, plain))).toEqual([]);
    expect(await refusal(d.as(userId, (tx) => billPrice(tx, plain, ws.projectId, NOW)))).toBeTruthy();
    const other = await d.workspace();
    const stranger = d.as(other.owner, (tx) => billPrice(tx, ownerOf(other), ws.projectId, NOW));
    expect(await refusal(stranger)).toMatch(/no fixed price/);
  });
});

test("hours on a fixed-price project are never billed, also those logged before it had a price", async () => {
  const { ws, member, run, bill, read } = await setUp();
  expect(await run((tx) => unbilledByClient(tx, ws.id))).toEqual([]);
  expect(await run((tx) => closeList(tx, member))).toEqual([]);
  expect(await refusal(run((tx) => billing.draftInvoice(tx, member, ws.clientId, NOW)))).toMatch(/nothing to bill/);
  const id = await bill();
  await run((tx) => billing.draftInvoice(tx, member, ws.clientId, NOW));
  expect((await read(id)).lines).toHaveLength(1);
});
