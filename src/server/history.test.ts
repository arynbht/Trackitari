import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { and, eq } from "drizzle-orm";
import { ownerOf, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { memberships, profiles, timeEntries } from "@/db/schema";
import { historyOf } from "./history";
import { draftInvoice, sendInvoice, updateDraft } from "./invoices";
import type { Member } from "./member";
import { recordPayment, recordStripeMoney } from "./payments";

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
  await d.db.update(profiles).set({ name: "Jordan Pike" }).where(eq(profiles.id, ws.owner));
  const id = await run(async (tx) => {
    await tx.insert(timeEntries).values({
      workspaceId: ws.id,
      userId: ws.owner,
      projectId: ws.projectId,
      workDate: "2026-12-04",
      minutes: 60,
      source: "typed",
    });
    return draftInvoice(tx, owner, ws.clientId, NOW);
  });
  const send = () => run((tx) => sendInvoice(tx, owner, id, NOW));
  const history = () => run((tx) => historyOf(tx, owner, id));
  return { ws, owner, run, id, send, history };
}

describe("an invoice's history", () => {
  test("reads what happened to the invoice and its payments, oldest first, with who did it", async () => {
    const { ws, owner, run, id, send, history } = await setUp();
    await run((tx) => updateDraft(tx, owner, id, { termsDays: 7, discountCents: 0, taxBasisPoints: 0, note: "Hi" }));
    await send();
    const paid = { amountCents: 4000, method: "bank" as const, receivedOn: "2026-12-09", note: "" };
    await run((tx) => recordPayment(tx, owner, id, paid, NOW));
    const rows = await history();
    expect(rows.map((row) => [row.table, row.action, row.by])).toEqual([
      ["invoices", "insert", "Jordan Pike"],
      ["invoices", "update", "Jordan Pike"],
      ["invoices", "update", "Jordan Pike"],
      ["payments", "insert", "Jordan Pike"],
    ]);
    expect(rows[0]).toMatchObject({ actorId: ws.owner, date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
  });

  test("leaves out other invoices and their payments", async () => {
    const { ws, owner, run, id, send } = await setUp();
    await send();
    const paid = { amountCents: 4000, method: "bank" as const, receivedOn: "2026-12-09", note: "" };
    await run((tx) => recordPayment(tx, owner, id, paid, NOW));
    const next = await run(async (tx) => {
      await tx.insert(timeEntries).values({
        workspaceId: ws.id,
        userId: ws.owner,
        projectId: ws.projectId,
        workDate: "2026-12-08",
        minutes: 30,
        source: "typed",
      });
      return draftInvoice(tx, owner, ws.clientId, NOW);
    });
    const rows = await run((tx) => historyOf(tx, owner, next));
    expect(rows.map((row) => [row.table, row.action])).toEqual([["invoices", "insert"]]);
  });

  test("says the app did what nobody signed in did", async () => {
    const { ws, id, send, history } = await setUp();
    await send();
    await d.asServer((tx) =>
      recordStripeMoney(tx, {
        externalId: `pi_${id}`,
        invoiceId: id,
        workspaceId: ws.id,
        amountCents: 10000,
        receivedOn: "2026-12-09",
        note: "",
      }),
    );
    expect((await history()).at(-1)).toMatchObject({ table: "payments", actorId: null, by: "The app" });
  });

  test("does not call a person who has left the app", async () => {
    const { ws, id, history } = await setUp();
    const manager = await d.join(ws.id, "manager");
    const theirs: Member = { ...ownerOf(ws), userId: manager, role: "manager" };
    await d.as(manager, (tx) =>
      updateDraft(tx, theirs, id, { termsDays: 7, discountCents: 0, taxBasisPoints: 0, note: "Hi" }),
    );
    await d.db.delete(memberships).where(and(eq(memberships.workspaceId, ws.id), eq(memberships.userId, manager)));
    expect((await history()).at(-1)).toMatchObject({ actorId: manager, by: "Someone who has left" });
  });

  test("shows a team member nothing", async () => {
    const { ws, owner, id } = await setUp();
    const userId = await d.join(ws.id, "member");
    const member: Member = { ...owner, userId, role: "member", canManage: false };
    expect(await d.as(userId, (tx) => historyOf(tx, member, id))).toEqual([]);
    const claimsToManage: Member = { ...member, role: "owner", canManage: true };
    expect(await d.as(userId, (tx) => historyOf(tx, claimsToManage, id))).toEqual([]);
  });

  test("shows another workspace nothing", async () => {
    const mine = await setUp();
    const theirs = await setUp();
    expect(await theirs.run((tx) => historyOf(tx, theirs.owner, mine.id))).toEqual([]);
  });
});
