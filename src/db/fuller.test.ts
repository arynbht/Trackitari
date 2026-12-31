import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { first, refusal, testDatabase } from "@test/database";
import { rowsOf, type Db } from "./client";
import * as t from "./schema";

/** What the second migration promises about rounding, tasks, credits, mileage and who sees what. */

let d: Awaited<ReturnType<typeof testDatabase>>;
type Workspace = Awaited<ReturnType<typeof d.workspace>>;

beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const hours = (ws: Workspace, minutes: number, over: Partial<typeof t.timeEntries.$inferInsert> = {}) => ({
  workspaceId: ws.id,
  userId: ws.owner,
  projectId: ws.projectId,
  workDate: "2026-12-09",
  minutes,
  ...over,
});
const log = (ws: Workspace, minutes: number, over = {}, by = ws.owner) =>
  d.as(by, async (tx) =>
    first(
      await tx
        .insert(t.timeEntries)
        .values(hours(ws, minutes, over))
        .returning(),
    ),
  );

describe("rounding", () => {
  test("the client's own step wins, time worked stays true, and a later change leaves old time alone", async () => {
    const ws = await d.workspace();
    expect(await log(ws, 41)).toMatchObject({ minutes: 41, chargeMinutes: 41 });
    await d.as(ws.owner, (tx) => tx.update(t.workspaces).set({ roundMinutes: 6 }).where(eq(t.workspaces.id, ws.id)));
    const six = await log(ws, 41);
    expect(six.chargeMinutes).toBe(42);
    await d.as(ws.owner, (tx) => tx.update(t.clients).set({ roundMinutes: 15 }).where(eq(t.clients.id, ws.clientId)));
    expect(await log(ws, 41)).toMatchObject({ minutes: 41, chargeMinutes: 45 });
    expect((await log(ws, 45)).chargeMinutes).toBe(45);
    const change = (set: object) =>
      d.as(ws.owner, async (tx) =>
        first(await tx.update(t.timeEntries).set(set).where(eq(t.timeEntries.id, six.id)).returning()),
      );
    expect((await change({ note: "Said more" })).chargeMinutes).toBe(42);
    expect((await change({ chargeMinutes: 600 })).chargeMinutes).toBe(42);
    expect((await change({ minutes: 46 })).chargeMinutes).toBe(60);
  });

  test("a client who wants a note on every entry gets one, except on imported time", async () => {
    const ws = await d.workspace();
    await d.as(ws.owner, (tx) => tx.update(t.clients).set({ noteRequired: true }).where(eq(t.clients.id, ws.clientId)));
    expect(await refusal(log(ws, 30))).toMatch(/wants a note on every entry/);
    await log(ws, 30, { note: "Fixed the menu" });
    await log(ws, 30, { source: "import" });
  });
});

describe("tasks", () => {
  const taskOf = (ws: Workspace, over = {}) =>
    d.as(ws.owner, async (tx) =>
      first(
        await tx
          .insert(t.tasks)
          .values({ workspaceId: ws.id, projectId: ws.projectId, name: crypto.randomUUID(), ...over })
          .returning(),
      ),
    );

  test("time goes on a task of its own project only", async () => {
    const [mine, theirs] = [await d.workspace(), await d.workspace()];
    await log(mine, 30, { taskId: (await taskOf(mine)).id });
    expect(await refusal(log(mine, 30, { taskId: (await taskOf(theirs)).id }))).toMatch(/foreign key/);
  });

  test("whoever is on a task can finish it, and change nothing else", async () => {
    const ws = await d.workspace();
    const helper = await d.join(ws.id, "member");
    const task = await taskOf(ws, { assignedTo: helper });
    const change = (set: object, id = task.id) =>
      d.as(helper, (tx) => tx.update(t.tasks).set(set).where(eq(t.tasks.id, id)).returning());
    expect(await change({ doneAt: new Date() })).toHaveLength(1);
    expect(await refusal(change({ estimateMinutes: 1 }))).toMatch(/owner or a manager/);
    expect(await change({ doneAt: new Date() }, (await taskOf(ws)).id)).toHaveLength(0);
  });

  test("a stranger can't be put on a task", async () => {
    const ws = await d.workspace();
    expect(await refusal(taskOf(ws, { assignedTo: await d.person() }))).toMatch(/isn't on your team/);
  });
});

describe("credits", () => {
  const paper = async (tx: Db, ws: Workspace, cents: number, creditsInvoiceId: string | null = null) => {
    const made = first(
      await tx
        .insert(t.invoices)
        .values({
          workspaceId: ws.id,
          clientId: ws.clientId,
          issueDate: "2026-12-01",
          dueDate: "2026-12-31",
          kind: creditsInvoiceId ? "credit" : "invoice",
          creditsInvoiceId,
        })
        .returning(),
    );
    await tx
      .insert(t.invoiceLines)
      .values({ workspaceId: ws.id, invoiceId: made.id, position: 1, description: "Work", amountCents: cents });
    return made.id;
  };
  const send = async (tx: Db, ws: Workspace, id: string) => {
    const [taken] = rowsOf<{ n: string }>(await tx.execute(sql`select public.take_invoice_number(${ws.id}) as n`));
    await tx.update(t.invoices).set({ number: taken?.n, sentAt: new Date() }).where(eq(t.invoices.id, id));
  };
  const totals = async (tx: Db, id: string) =>
    first(await tx.select().from(t.invoiceTotals).where(eq(t.invoiceTotals.invoiceId, id)));

  test("a sent credit takes its amount off what is owed, and never more than the invoice", async () => {
    const ws = await d.workspace();
    await d.as(ws.owner, async (tx) => {
      const invoice = await paper(tx, ws, 20000);
      await send(tx, ws, invoice);
      const credit = await paper(tx, ws, 5000, invoice);
      expect((await totals(tx, invoice)).balanceCents).toBe(20000);
      await send(tx, ws, credit);
      expect(await totals(tx, invoice)).toMatchObject({ totalCents: 20000, creditedCents: 5000, balanceCents: 15000 });
      expect(await totals(tx, credit)).toMatchObject({ status: "credit", balanceCents: 0 });
    });
    const again = d.as(ws.owner, async (tx) => {
      const [invoice] = await tx.select().from(t.invoices).where(eq(t.invoices.kind, "invoice"));
      await send(tx, ws, await paper(tx, ws, 15001, invoice?.id));
    });
    expect(await refusal(again)).toMatch(/more than the invoice/);
    const voided = d.as(ws.owner, (tx) =>
      tx.update(t.invoices).set({ voidedAt: new Date(), voidReason: "x" }).where(eq(t.invoices.kind, "invoice")),
    );
    expect(await refusal(voided)).toMatch(/Void the credit first/);
  });

  test("a draft, or another client's invoice, can't be credited", async () => {
    const [ws, other] = [await d.workspace(), await d.workspace()];
    const draft = d.as(ws.owner, async (tx) => paper(tx, ws, 100, await paper(tx, ws, 100)));
    expect(await refusal(draft)).toMatch(/that was sent/);
    const theirs = await d.as(other.owner, (tx) => paper(tx, other, 100));
    expect(await refusal(d.as(ws.owner, (tx) => paper(tx, ws, 100, theirs)))).toMatch(/own invoices|foreign key/);
  });
});

test("the ten thousandth invoice gets its own number", async () => {
  const ws = await d.workspace();
  await d.db.update(t.workspaces).set({ nextInvoiceNumber: 9999 }).where(eq(t.workspaces.id, ws.id));
  const take = () =>
    d.as(ws.owner, async (tx) => rowsOf(await tx.execute(sql`select public.take_invoice_number(${ws.id}) as n`)));
  expect([await take(), await take()]).toEqual([[{ n: "INV-9999" }], [{ n: "INV-10000" }]]);
});

test("mileage is the miles times the rate, whatever a form says", async () => {
  const ws = await d.workspace();
  const drive = (amountCents: number) =>
    d.as(ws.owner, (tx) =>
      tx.insert(t.expenses).values({
        workspaceId: ws.id,
        userId: ws.owner,
        projectId: ws.projectId,
        spentOn: "2026-12-09",
        description: "Drive to the office",
        milesTenths: 123,
        mileRateTenths: 725,
        amountCents,
      }),
    );
  await drive(892);
  expect(await refusal(drive(9999))).toMatch(/mileage_amount/);
});

test("a member can't read what a client's people, a person's pay or another's day says", async () => {
  const ws = await d.workspace();
  const [helper, other] = [await d.join(ws.id, "member"), await d.join(ws.id, "member")];
  await d.as(ws.owner, async (tx) => {
    await tx.insert(t.contacts).values({ workspaceId: ws.id, clientId: ws.clientId, name: "Priya" });
    await tx.insert(t.personTerms).values({ workspaceId: ws.id, userId: helper, payCents: 5500 });
    await tx
      .insert(t.notes)
      .values({ workspaceId: ws.id, clientId: ws.clientId, writtenBy: ws.owner, body: "Pays late" });
  });
  await d.as(other, (tx) =>
    tx.insert(t.dailyReports).values({ workspaceId: ws.id, userId: other, day: "2026-12-09", did: "Tests" }),
  );
  const seen = await d.as(helper, async (tx) => [
    await tx.$count(t.contacts),
    await tx.$count(t.personTerms),
    await tx.$count(t.notes),
    await tx.$count(t.dailyReports),
  ]);
  expect(seen).toEqual([0, 0, 0, 0]);
  const reword = d.as(ws.owner, (tx) => tx.update(t.dailyReports).set({ did: "Nothing" }));
  expect(await refusal(reword)).toMatch(/Only the person who wrote it/);
  await d.as(ws.owner, (tx) => tx.update(t.dailyReports).set({ unblockedAt: new Date() }));
});
