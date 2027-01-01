import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { atWork, only, toldWhy } from "../../test/at-work";
import type { Tx } from "./db";
import {
  bank,
  business,
  clients,
  invoiceLines,
  invoices,
  invoiceTotals,
  payments,
  projects,
  timeEntries,
} from "./schema";
import { unbilledByClient } from "./unbilled";

let work: Awaited<ReturnType<typeof atWork>>;
let invoice = "";
beforeEach(async () => {
  work = await atWork();
  invoice = await draft();
});

const draft = (clientId = work.clientId) =>
  work.run(
    async (tx) => only(await tx.insert(invoices).values({ clientId, currency: "USD", termsDays: 14 }).returning()).id,
  );
const ISSUED = { issueDate: "2026-12-31", dueDate: "2027-01-14", issuedAt: new Date("2026-12-31T12:00:00Z") };
const issue = (number = 1001, id = invoice) => change(id, { number, ...ISSUED });
const change = (id: string, set: Partial<typeof invoices.$inferInsert>) =>
  work.run((tx) => tx.update(invoices).set(set).where(eq(invoices.id, id)));
const cancel = (id = invoice) => change(id, { voidedAt: new Date("2027-01-01T12:00:00Z") });
const add = (line: Partial<typeof invoiceLines.$inferInsert>, invoiceId = invoice) =>
  work.run((tx) => tx.insert(invoiceLines).values({ invoiceId, position: 1, amountCents: 5_000, ...line }));
const hours = (timeEntryId: string, minutes = 60) =>
  add({ timeEntryId, minutes, rateCents: 10_000, amountCents: (minutes / 60) * 10_000, description: "Site" });
const lines = () => work.run((tx) => tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, invoice)));
const pay = (amountCents: number) =>
  work.run((tx) => tx.insert(payments).values({ invoiceId: invoice, amountCents, receivedOn: "2027-01-05" }));
const totals = async () =>
  only(await work.run((tx) => tx.select().from(invoiceTotals).where(eq(invoiceTotals.invoiceId, invoice))));
const setTime = (id: string, set: Partial<typeof timeEntries.$inferInsert>) =>
  work.run((tx) => tx.update(timeEntries).set(set).where(eq(timeEntries.id, id)));
const another = (values: Partial<typeof projects.$inferInsert> = {}) =>
  work.run(async (tx) => {
    const client = only(await tx.insert(clients).values({ name: "Marsh" }).returning());
    return only(
      await tx
        .insert(projects)
        .values({ clientId: client.id, name: "Shop", ...values })
        .returning(),
    );
  });

describe("a draft", () => {
  it("follows its hours when they change, and keeps words the person wrote", async () => {
    const { id } = await work.log(1, { note: "Site" });
    await hours(id);
    await setTime(id, { minutes: 90, note: "Site and shop", workDate: "2026-12-10" });
    expect(only(await lines())).toMatchObject({
      minutes: 90,
      amountCents: 15_000,
      description: "Site and shop",
      heading: "Project",
      workDate: "2026-12-10",
    });
    await work.run((tx) => tx.update(invoiceLines).set({ description: "My own words" }));
    await setTime(id, { note: "Something else" });
    expect(only(await lines()).description).toBe("My own words");
  });

  it("lets hours go when they are deleted, not billable or moved to another client", async () => {
    const other = await another();
    const gone = await work.log(1);
    const free = await work.log(1);
    const moved = await work.log(1);
    for (const { id } of [gone, free, moved]) await hours(id);
    await work.run((tx) => tx.delete(timeEntries).where(eq(timeEntries.id, gone.id)));
    await setTime(free.id, { billable: false });
    await setTime(moved.id, { projectId: other.id });
    expect(await lines()).toEqual([]);
  });

  it("takes the new project's rate when hours move to one", async () => {
    const { id } = await work.log(1);
    await hours(id);
    const next = await work.run(async (tx) =>
      only(await tx.insert(projects).values({ clientId: work.clientId, name: "Shop", rateCents: 7_000 }).returning()),
    );
    await setTime(id, { projectId: next.id });
    expect(only(await lines())).toMatchObject({ heading: "Shop", rateCents: 7_000, amountCents: 7_000 });
  });

  it("is one for each client, and starts without a number", async () => {
    expect(await toldWhy(draft())).toMatch(/already exists/);
    const made = work.run((tx) =>
      tx.insert(invoices).values({ clientId: work.clientId, currency: "USD", termsDays: 0, number: 1, ...ISSUED }),
    );
    expect(await toldWhy(made)).toMatch(/starts as a draft/);
  });

  it("only takes finished, billable hours of its own client, once", async () => {
    const other = await another();
    const { id } = await work.log(1);
    await hours(id);
    expect(await toldWhy(hours(id))).toMatch(/already/);
    for (const wrong of [
      await work.log(1, { billable: false }),
      await work.log(1, { projectId: other.id }),
      await work.log(1, { minutes: null, startedAt: new Date("2026-12-09T10:00:00Z") }),
    ]) {
      expect(await toldWhy(hours(wrong.id))).toMatch(/Only finished, billable time/);
    }
  });

  it("can't say one thing and charge another", async () => {
    const wrong = add({ minutes: 60, rateCents: 10_000, amountCents: 10_001 });
    await expect(wrong).rejects.toThrow();
  });
});

describe("an invoice with its number", () => {
  let entry = "";
  beforeEach(async () => {
    entry = (await work.log(1, { note: "Site" })).id;
    await hours(entry);
  });

  it("never changes: not its words, its lines, its number or itself", async () => {
    await issue();
    const tries: ((tx: Tx) => Promise<unknown>)[] = [
      (tx) => tx.update(invoices).set({ note: "More" }),
      (tx) => tx.update(invoices).set({ payTo: [["Account number", "1"]] }),
      (tx) => tx.update(invoices).set({ toName: "Someone else" }),
      (tx) => tx.update(invoices).set({ number: 7 }),
      (tx) => tx.update(invoices).set({ issuedAt: null, number: null, issueDate: null, dueDate: null }),
      (tx) => tx.update(invoiceLines).set({ description: "More" }),
      (tx) => tx.delete(invoiceLines),
      (tx) => tx.delete(invoices),
    ];
    for (const attempt of tries) expect(await toldWhy(work.run(attempt))).toMatch(/has its number/);
    expect(await toldWhy(add({}))).toMatch(/has its number/);
    await change(invoice, { emailedAt: new Date("2026-12-31T13:00:00Z") });
  });

  it("holds its hours, and lets everything else about them change", async () => {
    await issue();
    for (const set of [{ minutes: 30 }, { note: "Other" }, { billable: false }, { workDate: "2026-12-01" }]) {
      expect(await toldWhy(setTime(entry, set))).toMatch(/is on an invoice/);
    }
    expect(await toldWhy(work.run((tx) => tx.delete(timeEntries)))).toMatch(/is on an invoice/);
    await setTime(entry, { taskId: null, sourceLabel: "Typed" });
    expect(await work.run(unbilledByClient)).toEqual([]);
  });

  it("lets its hours go when it is canceled, and still reads the same", async () => {
    await issue();
    await cancel();
    expect(only(await work.run(unbilledByClient)).cents).toBe(10_000);
    await setTime(entry, { minutes: 120 });
    await work.run((tx) => tx.delete(timeEntries));
    expect(only(await lines())).toMatchObject({ minutes: 60, amountCents: 10_000, timeEntryId: null });
    expect(await toldWhy(change(invoice, { voidedAt: null }))).toMatch(/for good/);
  });

  it("can't come to nothing, or take a number that is used", async () => {
    const empty = await draft((await another()).clientId);
    expect(await toldWhy(issue(1002, empty))).toMatch(/comes to nothing/);
    await issue();
    await add({}, empty);
    expect(await toldWhy(issue(1001, empty))).toMatch(/already exists/);
    await issue(1002, empty);
  });

  it("adds up with a discount and tax, and takes payments up to what is left", async () => {
    await change(invoice, { discountCents: 1_000, taxBasisPoints: 825 });
    expect(await toldWhy(pay(1))).toMatch(/more than is left/);
    await issue();
    expect(await totals()).toMatchObject({ subtotalCents: 10_000, taxCents: 743, totalCents: 9_743 });
    await pay(4_000);
    expect(await toldWhy(pay(5_744))).toMatch(/more than is left/);
    expect(await toldWhy(cancel())).toMatch(/Take the payment off/);
    await pay(5_743);
    expect((await totals()).balanceCents).toBe(0);
    await work.run((tx) => tx.delete(payments));
    await cancel();
    expect(await toldWhy(pay(1))).toMatch(/more than is left/);
  });

  it("isn't priced again when the first rate of all is set", async () => {
    const free = await another();
    const { id } = await work.log(1, { projectId: free.id });
    const other = await draft(free.clientId);
    await add({ timeEntryId: id, minutes: 60, rateCents: 0, amountCents: 0 }, other);
    await add({ position: 2 }, other);
    await issue(1005, other);
    await work.run((tx) => tx.update(business).set({ rateCents: 9_000 }));
    const [row] = await work.run((tx) => tx.select().from(timeEntries).where(eq(timeEntries.id, id)));
    expect(row?.rateCents).toBe(0);
  });
});

describe("a fixed price", () => {
  it("is billed once, follows the project while on a draft, and is let go when canceled", async () => {
    const priced = await another({ fixedCents: 180_000, billable: false });
    const id = await draft(priced.clientId);
    const bill = () => add({ priceOf: priced.id, amountCents: 180_000, description: "Fixed price" }, id);
    await bill();
    expect(await toldWhy(bill())).toMatch(/already/);
    await work.run((tx) =>
      tx.update(projects).set({ fixedCents: 200_000, name: "Order form" }).where(eq(projects.id, priced.id)),
    );
    const line = () => work.run((tx) => tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, id)));
    expect(only(await line())).toMatchObject({ amountCents: 200_000, heading: "Order form" });
    await issue(1003, id);
    expect(await toldWhy(work.run((tx) => tx.delete(projects).where(eq(projects.id, priced.id))))).toMatch(
      /so it stays/,
    );
    await cancel(id);
    await work.run((tx) => tx.delete(projects).where(eq(projects.id, priced.id)));
    expect(only(await line())).toMatchObject({ amountCents: 200_000, priceOf: null });
  });

  it("isn't taken from a project without one, or from another client", async () => {
    expect(await toldWhy(add({ priceOf: work.projectId }))).toMatch(/Only a fixed price/);
    const priced = await another({ fixedCents: 5_000, billable: false });
    expect(await toldWhy(add({ priceOf: priced.id }))).toMatch(/Only a fixed price/);
  });
});

it("keeps one row of bank details", async () => {
  await work.run((tx) => tx.update(bank).set({ country: "US", accountNumber: "00001234" }));
  expect(await toldWhy(work.run((tx) => tx.delete(bank)))).toMatch(/emptied, not deleted/);
});
