import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { atWork, only, toldWhy } from "../../test/at-work";
import { business, clients, expenseLines, expenses, files, invoiceLines, invoices, projects } from "./schema";

type Expense = Partial<typeof expenses.$inferInsert>;

let work: Awaited<ReturnType<typeof atWork>>;
let invoice = "";
beforeEach(async () => {
  work = await atWork();
  invoice = await draft();
  await setRate(700);
});

const setRate = (distanceRate: number | null, distanceUnit: "mi" | "km" = "mi") =>
  work.run((tx) => tx.update(business).set({ distanceRate, distanceUnit }));
const draft = (clientId = work.clientId) =>
  work.run(
    async (tx) => only(await tx.insert(invoices).values({ clientId, currency: "USD", termsDays: 14 }).returning()).id,
  );
const change = (id: string, set: Partial<typeof invoices.$inferInsert>) =>
  work.run((tx) => tx.update(invoices).set(set).where(eq(invoices.id, id)));
const issue = (number = 1001, id = invoice) =>
  change(id, { number, issueDate: "2026-12-31", dueDate: "2027-01-14", issuedAt: new Date("2026-12-31T12:00:00Z") });
const cancel = () => change(invoice, { voidedAt: new Date("2027-01-01T12:00:00Z") });
const spend = (more: Expense = {}) =>
  work.run(async (tx) =>
    only(
      await tx
        .insert(expenses)
        .values({
          spentOn: "2026-12-04",
          description: "Train",
          category: "travel",
          amountCents: 4_500,
          clientId: work.clientId,
          billable: true,
          ...more,
        })
        .returning(),
    ),
  );
const drive = (more: Expense = {}) => spend({ amountCents: 0, distanceTenths: 240, ...more });
const setExpense = (id: string, set: Expense) =>
  work.run((tx) => tx.update(expenses).set(set).where(eq(expenses.id, id)));
const kept = async (id: string) => only(await work.run((tx) => tx.select().from(expenses).where(eq(expenses.id, id))));
const saysOf = async (id: string) =>
  only(await work.run((tx) => tx.select().from(expenseLines).where(eq(expenseLines.expenseId, id))));
/** Puts an expense on an invoice as it says and charges now. */
const bill = async (expenseId: string, invoiceId = invoice) => {
  const { heading, description, chargeCents } = await saysOf(expenseId);
  await work.run((tx) =>
    tx
      .insert(invoiceLines)
      .values({ invoiceId, position: 1, heading, description, amountCents: chargeCents, expenseId }),
  );
};
const lines = () => work.run((tx) => tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, invoice)));
const otherClient = () =>
  work.run(async (tx) => {
    const client = only(await tx.insert(clients).values({ name: "Marsh" }).returning());
    const project = only(await tx.insert(projects).values({ clientId: client.id, name: "Shop" }).returning());
    return { clientId: client.id, projectId: project.id };
  });

describe("an expense", () => {
  it("is for a project of its own client, and paid back only by a client", async () => {
    const other = await otherClient();
    expect(await toldWhy(spend({ projectId: other.projectId }))).toMatch(/belongs to another client/);
    const { id } = await spend({ projectId: work.projectId });
    expect(await toldWhy(setExpense(id, { clientId: other.clientId }))).toMatch(/belongs to another client/);
    await expect(spend({ clientId: null })).rejects.toThrow();
    await expect(spend({ clientId: null, projectId: work.projectId, billable: false })).rejects.toThrow();
  });

  it("comes to something", async () => {
    await expect(spend({ amountCents: 0 })).rejects.toThrow();
    await expect(spend({ amountCents: -100 })).rejects.toThrow();
  });
});

describe("a drive", () => {
  it("is priced when it is logged, whatever was sent", async () => {
    const { id } = await drive({ distanceRate: 9_000, distanceUnit: "km", amountCents: 216_00 });
    expect(await kept(id)).toMatchObject({ distanceRate: 700, distanceUnit: "mi", amountCents: 1_680 });
  });

  it("keeps its rate when the rate changes, and when its own distance does", async () => {
    const { id } = await drive();
    await setRate(500, "km");
    expect(await kept(id)).toMatchObject({ distanceRate: 700, distanceUnit: "mi", amountCents: 1_680 });
    await setExpense(id, { distanceTenths: 100, distanceRate: null, distanceUnit: null, amountCents: 0 });
    expect(await kept(id)).toMatchObject({ distanceRate: 700, distanceUnit: "mi", amountCents: 700 });
    const later = await drive();
    expect(await kept(later.id)).toMatchObject({ distanceRate: 500, distanceUnit: "km", amountCents: 1_200 });
  });

  it("can't cost something else than its distance at its rate", async () => {
    const { id } = await drive();
    await expect(setExpense(id, { amountCents: 9_999 })).rejects.toThrow();
    await expect(setExpense(id, { distanceTenths: 100 })).rejects.toThrow();
  });

  it("needs a rate, and has to come to something", async () => {
    await setRate(1);
    expect(await toldWhy(drive({ distanceTenths: 1 }))).toMatch(/comes to nothing/);
    await setRate(null);
    expect(await toldWhy(drive())).toMatch(/comes to first/);
    const { id } = await spend();
    expect(await toldWhy(setExpense(id, { amountCents: 0, distanceTenths: 100 }))).toMatch(/comes to first/);
  });

  it("says how far on an invoice", async () => {
    expect((await saysOf((await drive()).id)).description).toBe("Train, 24 miles");
    expect((await saysOf((await drive({ distanceTenths: 10 })).id)).description).toBe("Train, 1 mile");
    await setRate(500, "km");
    expect((await saysOf((await drive({ distanceTenths: 12_045 })).id)).description).toBe("Train, 1204.5 km");
  });
});

describe("an expense on a draft", () => {
  it("is charged with the percentage on top, under its project or by itself", async () => {
    const { id } = await spend({ markupBasisPoints: 1_250, amountCents: 333, projectId: work.projectId });
    expect(await saysOf(id)).toMatchObject({ heading: "Project", chargeCents: 375 });
    expect(await saysOf((await spend()).id)).toMatchObject({ heading: "Expenses", chargeCents: 4_500 });
  });

  it("goes on it once, and only when this client pays it back", async () => {
    const { id } = await spend();
    await bill(id);
    expect(await toldWhy(bill(id))).toMatch(/already/);
    const other = await otherClient();
    for (const wrong of [await spend({ billable: false }), await spend({ clientId: other.clientId })]) {
      expect(await toldWhy(bill(wrong.id))).toMatch(/Only an expense this client pays back/);
    }
  });

  it("shares no line with hours or a price, and never leaves its line", async () => {
    const { id } = await spend();
    const entry = await work.log(1);
    const both = work.run((tx) =>
      tx
        .insert(invoiceLines)
        .values({ invoiceId: invoice, position: 1, amountCents: 1, expenseId: id, timeEntryId: entry.id }),
    );
    expect(await toldWhy(both)).toMatch(/bills one thing/);
    await bill(id);
    const other = await spend();
    for (const expenseId of [other.id, null]) {
      const moved = work.run((tx) => tx.update(invoiceLines).set({ expenseId }));
      expect(await toldWhy(moved)).toMatch(/bills one thing/);
    }
    const hours = work.run((tx) => tx.update(invoiceLines).set({ timeEntryId: entry.id }));
    expect(await toldWhy(hours)).toMatch(/bills one thing/);
  });

  it("is followed when it changes, and keeps words and an amount the person typed", async () => {
    const { id } = await spend();
    await bill(id);
    await setExpense(id, {
      description: "Train and bus",
      amountCents: 5_000,
      markupBasisPoints: 1_000,
      spentOn: "2026-12-05",
      projectId: work.projectId,
    });
    expect(only(await lines())).toMatchObject({
      heading: "Project",
      description: "Train and bus",
      amountCents: 5_500,
      workDate: "2026-12-05",
    });
    await work.run((tx) => tx.update(projects).set({ name: "New site" }));
    expect(only(await lines()).heading).toBe("New site");
    await work.run((tx) => tx.update(invoiceLines).set({ description: "Getting there", amountCents: 5_200 }));
    await setExpense(id, { description: "Bus", amountCents: 900 });
    expect(only(await lines())).toMatchObject({ description: "Getting there", amountCents: 5_200 });
  });

  it("is followed when a drive gets longer, or becomes money that was spent", async () => {
    const { id } = await drive({ markupBasisPoints: 1_000 });
    await bill(id);
    await setExpense(id, { distanceTenths: 300, distanceRate: null, distanceUnit: null, amountCents: 0 });
    expect(only(await lines())).toMatchObject({ description: "Train, 30 miles", amountCents: 2_310 });
    await setExpense(id, { distanceTenths: null, distanceRate: null, distanceUnit: null, amountCents: 4_000 });
    expect(only(await lines())).toMatchObject({ description: "Train", amountCents: 4_400 });
  });

  it("comes off when it is deleted, for another client, or not paid back any more", async () => {
    const other = await otherClient();
    const [gone, free, moved] = [await spend(), await spend(), await spend()];
    for (const { id } of [gone, free, moved]) await bill(id);
    await work.run((tx) => tx.delete(expenses).where(eq(expenses.id, gone.id)));
    await setExpense(free.id, { billable: false });
    await setExpense(moved.id, { clientId: other.clientId });
    expect(await lines()).toEqual([]);
  });
});

describe("an expense on an invoice with its number", () => {
  let id = "";
  beforeEach(async () => {
    ({ id } = await spend({ projectId: work.projectId }));
    await bill(id);
    await issue();
  });

  it("can't change or go, except for what only the person sees", async () => {
    for (const set of [
      { amountCents: 1 },
      { description: "Other" },
      { spentOn: "2026-12-01" },
      { billable: false },
      { markupBasisPoints: 500 },
      { projectId: null },
      { amountCents: 0, distanceTenths: 100 },
    ]) {
      expect(await toldWhy(setExpense(id, set))).toMatch(/is on an invoice/);
    }
    expect(await toldWhy(work.run((tx) => tx.delete(expenses)))).toMatch(/is on an invoice/);
    await setExpense(id, { category: "other" });
    const loose = work.run((tx) => tx.update(invoiceLines).set({ expenseId: null }));
    expect(await toldWhy(loose)).toMatch(/bills one thing/);
    await work.run((tx) => tx.update(projects).set({ name: "New site" }));
    expect(only(await lines()).heading).toBe("Project");
  });

  it("is let go when the invoice is canceled, which still reads the same", async () => {
    await cancel();
    const next = await draft();
    await bill(id, next);
    await work.run((tx) => tx.delete(invoices).where(eq(invoices.id, next)));
    await setExpense(id, { amountCents: 9_000 });
    await work.run((tx) => tx.delete(expenses));
    expect(only(await lines())).toMatchObject({ description: "Train", amountCents: 4_500, expenseId: null });
  });
});

describe("a file", () => {
  const keep = (values: Partial<typeof files.$inferInsert>) =>
    work.run((tx) => tx.insert(files).values({ name: "Receipt.pdf", content: Uint8Array.of(1, 2), ...values }));

  it("is about one client or one expense, and an expense has one receipt", async () => {
    const { id: expenseId } = await spend();
    await keep({ expenseId });
    await expect(keep({ expenseId })).rejects.toThrow();
    await expect(keep({})).rejects.toThrow();
    await expect(keep({ expenseId, clientId: work.clientId })).rejects.toThrow();
    const other = await otherClient();
    expect(await toldWhy(keep({ clientId: work.clientId, projectId: other.projectId }))).toMatch(/another client/);
  });

  it("never changes, holds something, and goes with its expense", async () => {
    const { id: expenseId } = await spend();
    await keep({ expenseId });
    expect(await toldWhy(work.run((tx) => tx.update(files).set({ name: "Other.pdf" })))).toMatch(/add the new one/);
    await expect(keep({ clientId: work.clientId, content: new Uint8Array() })).rejects.toThrow();
    await expect(keep({ clientId: work.clientId, content: new Uint8Array(10_485_761) })).rejects.toThrow();
    await work.run((tx) => tx.delete(expenses));
    expect(await work.run((tx) => tx.select({ id: files.id }).from(files))).toEqual([]);
  });
});
