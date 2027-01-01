import { asc, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { atWork, ME, only, toldWhy } from "../../test/at-work";
import { billPrice, deleteDraft, draftInvoice, pricesToBill, removeLine, saveLine, updateDraft } from "./drafts";
import { business, clients, invoiceLines, invoices, projects, timeEntries } from "./schema";
import { unbilledByClient } from "./unbilled";

let work: Awaited<ReturnType<typeof atWork>>;
beforeEach(async () => {
  work = await atWork();
});

const draft = (emptyIsFine = false, clientId = work.clientId) =>
  work.run((tx) => draftInvoice(tx, ME, clientId, { emptyIsFine }));
const linesOf = (id: string) =>
  work.run((tx) =>
    tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, id)).orderBy(asc(invoiceLines.position)),
  );
const invoiceOf = async (id: string) =>
  only(await work.run((tx) => tx.select().from(invoices).where(eq(invoices.id, id))));
const change = (id: string, set: Partial<typeof invoices.$inferInsert>) =>
  work.run((tx) => tx.update(invoices).set(set).where(eq(invoices.id, id)));
const issue = (id: string) =>
  change(id, {
    number: 1001,
    issueDate: "2026-12-31",
    dueDate: "2027-01-14",
    issuedAt: new Date("2026-12-31T12:00:00Z"),
  });
const cancel = (id: string) => change(id, { voidedAt: new Date("2027-01-01T12:00:00Z") });
const project = (values: Partial<typeof projects.$inferInsert> = {}) =>
  work.run(async (tx) =>
    only(
      await tx
        .insert(projects)
        .values({ clientId: work.clientId, name: "Shop", ...values })
        .returning(),
    ),
  );
const priced = (values: Partial<typeof projects.$inferInsert> = {}) =>
  project({ fixedCents: 180_000, billable: false, ...values });
const otherClient = (name = "Marsh") =>
  work.run(async (tx) => only(await tx.insert(clients).values({ name }).returning()));

describe("drafting an invoice", () => {
  it("has a line for every hour to bill, by project, day and start, priced as logged", async () => {
    const early = await project({ name: "App", rateCents: 7_000 });
    const at = (time: string) => ({
      startedAt: new Date(`2026-12-09T${time}:00Z`),
      endedAt: new Date(`2026-12-09T${time.slice(0, 2)}:45:00Z`),
    });
    await work.log(1, { note: "Afternoon", ...at("14:00") });
    await work.log(1, { note: "Morning", ...at("09:00") });
    await work.log(1, { note: "Day before", workDate: "2026-12-08" });
    await work.log(1, { note: "Screens", projectId: early.id, minutes: 20 });

    const lines = await linesOf(await draft());

    expect(lines.map((line) => line.description)).toEqual(["Screens", "Day before", "Morning", "Afternoon"]);
    expect(lines[0]).toMatchObject({
      heading: "App",
      workDate: "2026-12-09",
      minutes: 20,
      rateCents: 7_000,
      amountCents: 2_333,
    });
  });

  it("charges the rounded minutes", async () => {
    await work.run((tx) => tx.update(clients).set({ roundMinutes: 15 }));
    await work.log(1, { minutes: 20 });
    expect(only(await linesOf(await draft()))).toMatchObject({ minutes: 30, amountCents: 5_000 });
  });

  it("leaves out hours that aren't billable, finished, this client's or behind a fixed price", async () => {
    const other = await otherClient();
    const theirs = await project({ clientId: other.id });
    const fixed = await priced({ name: "Logo" });
    await work.log(1, { billable: false });
    await work.log(1, { minutes: null, startedAt: new Date("2026-12-09T10:00:00Z") });
    await work.log(1, { projectId: theirs.id });
    await work.log(1, { projectId: fixed.id });
    await work.log(1, { note: "Owed" });
    expect((await linesOf(await draft())).map((line) => line.description)).toEqual(["Owed"]);
  });

  it("is the open one when there is one, with only the new hours added after the rest", async () => {
    await work.log(1, { note: "First" });
    const id = await draft();
    await work.log(1, { note: "Later", workDate: "2026-12-01" });

    expect(await draft()).toBe(id);
    expect(await draft()).toBe(id);
    expect((await linesOf(id)).map((line) => line.description)).toEqual(["First", "Later"]);
  });

  it("leaves hours on a numbered invoice alone, and takes them again once it is canceled", async () => {
    await work.log(1, { note: "Site" });
    const first = await draft();
    await issue(first);
    expect(await toldWhy(draft())).toBe("There is nothing to bill Harbor for yet.");
    await cancel(first);
    const second = await draft();
    expect(second).not.toBe(first);
    expect(only(await linesOf(second)).description).toBe("Site");
  });

  it("is refused with nothing to bill, unless an empty one is fine", async () => {
    expect(await toldWhy(draft())).toBe("There is nothing to bill Harbor for yet.");
    expect(await work.run((tx) => tx.select().from(invoices))).toEqual([]);
    const id = await draft(true);
    expect(await linesOf(id)).toEqual([]);
    expect(await toldWhy(draft())).toBe("There is nothing to bill Harbor for yet.");
  });

  it("gives the client's days to pay, or else the business's, in the person's currency", async () => {
    await work.run((tx) => tx.update(business).set({ paymentTermsDays: 21 }));
    const euros = await work.run((tx) =>
      draftInvoice(tx, { ...ME, currency: "EUR" }, work.clientId, { emptyIsFine: true }),
    );
    expect(await invoiceOf(euros)).toMatchObject({ termsDays: 21, currency: "EUR" });

    const other = await otherClient();
    await work.run((tx) => tx.update(clients).set({ paymentTermsDays: 0 }).where(eq(clients.id, other.id)));
    expect(await invoiceOf(await draft(true, other.id))).toMatchObject({ termsDays: 0 });
  });

  it("takes nothing more once the person bills in another currency, until it is sent or deleted", async () => {
    await work.log(1);
    const id = await draft();
    const euros = { ...ME, currency: "EUR" };
    const inEuros = () => work.run((tx) => draftInvoice(tx, euros, work.clientId));
    expect(await inEuros()).toBe(id);
    const logo = await priced({ name: "Logo" });
    const why = "The draft for Harbor is in USD, and you bill in EUR now. Send that draft or delete it first.";
    expect(await toldWhy(work.run((tx) => billPrice(tx, euros, logo.id)))).toBe(why);
    await work.log(1, { note: "Later" });
    expect(await toldWhy(inEuros())).toBe(why);
    expect(await linesOf(id)).toHaveLength(1);
    await issue(id);
    expect(await invoiceOf(await inEuros())).toMatchObject({ currency: "EUR" });
  });

  it("is refused for a client who isn't there", async () => {
    expect(await toldWhy(draft(true, crypto.randomUUID()))).toBe("That client isn't there.");
  });
});

describe("a fixed price", () => {
  it("is listed until it is on an invoice, archived projects too", async () => {
    const other = await otherClient("Abbey");
    const theirs = await priced({ clientId: other.id, name: "Sign", fixedCents: 5_000 });
    const old = await priced({ name: "Logo", archivedAt: new Date("2026-12-01T00:00:00Z") });

    expect(await work.run((tx) => pricesToBill(tx))).toEqual([
      { clientId: other.id, clientName: "Abbey", projectId: theirs.id, projectName: "Sign", cents: 5_000 },
      { clientId: work.clientId, clientName: "Harbor", projectId: old.id, projectName: "Logo", cents: 180_000 },
    ]);
    expect((await work.run((tx) => pricesToBill(tx, work.clientId))).map((price) => price.projectId)).toEqual([old.id]);
  });

  it("goes on the client's draft as a line, without pulling in hours", async () => {
    await work.log(1);
    const logo = await priced({ name: "Logo" });

    const id = await work.run((tx) => billPrice(tx, ME, logo.id));

    expect(only(await linesOf(id))).toMatchObject({
      heading: "Logo",
      description: "Fixed price",
      amountCents: 180_000,
      priceOf: logo.id,
      minutes: null,
      workDate: null,
    });
    expect(await work.run((tx) => pricesToBill(tx))).toEqual([]);
    expect(await toldWhy(work.run((tx) => billPrice(tx, ME, logo.id)))).toBe("That price is on an invoice already.");
    expect(await draft()).toBe(id);
    expect(await linesOf(id)).toHaveLength(2);
  });

  it("is listed again once its invoice is canceled", async () => {
    const logo = await priced();
    const id = await work.run((tx) => billPrice(tx, ME, logo.id));
    await issue(id);
    expect(await work.run((tx) => pricesToBill(tx))).toEqual([]);
    await cancel(id);
    expect(only(await work.run((tx) => pricesToBill(tx))).projectId).toBe(logo.id);
  });

  it("is refused for a project without one", async () => {
    expect(await toldWhy(work.run((tx) => billPrice(tx, ME, work.projectId)))).toBe(
      "That project has no price to bill.",
    );
  });
});

describe("a line on a draft", () => {
  let id = "";
  beforeEach(async () => {
    await work.log(1, { note: "Site" });
    id = await draft();
  });

  const save = (line: Parameters<typeof saveLine>[2]) => work.run((tx) => saveLine(tx, id, line));

  it("of the person's own goes after the last one, may be below zero, and can be changed", async () => {
    const added = await save({ description: "Deposit paid", amountCents: -2_000 });
    expect((await linesOf(id))[1]).toMatchObject({ id: added, description: "Deposit paid", amountCents: -2_000 });
    await save({ id: added, description: "Deposit", amountCents: -2_500 });
    await save({ id: added, description: "Deposit taken off" });
    expect((await linesOf(id))[1]).toMatchObject({ description: "Deposit taken off", amountCents: -2_500 });
  });

  it("needs an amount when it is new", async () => {
    expect(await toldWhy(save({ description: "Travel" }))).toBe("Enter an amount for this line.");
    expect(await linesOf(id)).toHaveLength(1);
  });

  it("billing hours only changes its words", async () => {
    const line = only(await linesOf(id));
    await save({ id: line.id, description: "Site visit", amountCents: 1 });
    expect(only(await linesOf(id))).toEqual({ ...line, description: "Site visit" });
  });

  it("comes off, and its hours can be billed again", async () => {
    await removeFirst();
    expect(await linesOf(id)).toEqual([]);
    expect(only(await work.run(unbilledByClient)).cents).toBe(10_000);
    await draft();
    expect(only(await linesOf(id)).description).toBe("Site");
  });

  it("is only changed or taken off on its own invoice", async () => {
    const line = only(await linesOf(id));
    const other = await draft(true, (await otherClient()).id);
    const tries = [
      work.run((tx) => saveLine(tx, other, { id: line.id, description: "Mine" })),
      work.run((tx) => removeLine(tx, other, line.id)),
    ];
    for (const attempt of tries) expect(await toldWhy(attempt)).toBe("That line isn't there.");
    expect(only(await linesOf(id))).toEqual(line);
  });

  it("stays as it is once the invoice has its number", async () => {
    const line = only(await linesOf(id));
    await issue(id);
    for (const attempt of [
      () => save({ description: "Travel", amountCents: 100 }),
      () => save({ id: line.id, description: "Other words" }),
      removeFirst,
    ]) {
      expect(await toldWhy(attempt())).toMatch(/has its number, so it can't change/);
    }
  });

  async function removeFirst() {
    const [line] = await linesOf(id);
    await work.run((tx) => removeLine(tx, id, line?.id ?? ""));
  }
});

describe("changing a draft", () => {
  let id = "";
  beforeEach(async () => {
    await work.log(1);
    id = await draft();
  });

  const terms = { termsDays: 7, discountCents: 10_000, taxBasisPoints: 825, note: "Thank you" };
  const update = (more: Partial<typeof terms> = {}) => work.run((tx) => updateDraft(tx, id, { ...terms, ...more }));

  it("saves the days to pay, discount, tax and note", async () => {
    await update();
    expect(await invoiceOf(id)).toMatchObject(terms);
  });

  it("refuses a discount larger than the lines", async () => {
    expect(await toldWhy(update({ discountCents: 10_001 }))).toBe("The discount is more than the lines add up to.");
    expect(await invoiceOf(id)).toMatchObject({ discountCents: 0, note: "" });
  });

  it("can be changed while its lines add up to less than nothing", async () => {
    await work.run((tx) => saveLine(tx, id, { description: "Paid twice last time", amountCents: -50_000 }));
    await update({ discountCents: 0 });
    expect(await invoiceOf(id)).toMatchObject({ termsDays: 7, note: "Thank you" });
    expect(await toldWhy(update({ discountCents: 1 }))).toBe("The discount is more than the lines add up to.");
  });

  it("deletes it and leaves its hours to be billed", async () => {
    await work.run((tx) => deleteDraft(tx, id));
    expect(await work.run((tx) => tx.select().from(invoices))).toEqual([]);
    expect(await work.run((tx) => tx.select().from(invoiceLines))).toEqual([]);
    expect(await work.run((tx) => tx.select().from(timeEntries))).toHaveLength(1);
    expect(only(await work.run(unbilledByClient)).cents).toBe(10_000);
  });

  it("is refused once the invoice has its number", async () => {
    await issue(id);
    expect(await toldWhy(update())).toBe(
      "This invoice has its number, so it can't change. Cancel it and make a new one.",
    );
    expect(await toldWhy(update({ discountCents: 99_000 }))).toMatch(/has its number/);
    expect(await toldWhy(work.run((tx) => deleteDraft(tx, id)))).toBe(
      "This invoice has its number, so it stays. Cancel it instead.",
    );
  });

  it("is refused for a draft that isn't there", async () => {
    id = crypto.randomUUID();
    expect(await toldWhy(update())).toBe("That draft isn't there.");
    expect(await toldWhy(work.run((tx) => deleteDraft(tx, id)))).toBe("That draft isn't there.");
  });
});
