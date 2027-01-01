import { beforeEach, describe, expect, it } from "vitest";
import { atWork, ME, only, toldWhy } from "../../test/at-work";
import { draftInvoice } from "./drafts";
import { expenseCsv } from "./expense-csv";
import { deleteExpense, listExpenses, saveExpense, type ExpenseInput } from "./expenses";
import { putReceipt } from "./files";
import { sheetOf } from "./invoice-sheet";
import { issueInvoice } from "./invoices";
import { moneyOf, projectOf } from "./project-page";
import { business, clients } from "./schema";
import { unbilledByClient } from "./unbilled";

const NOW = new Date("2026-12-09T12:00:00Z");

let work: Awaited<ReturnType<typeof atWork>>;
beforeEach(async () => {
  work = await atWork();
  await work.run((tx) => tx.update(business).set({ name: "Pike", distanceRate: 700 }));
});

const save = (more: Partial<ExpenseInput> = {}) =>
  work.run((tx) =>
    saveExpense(
      tx,
      ME,
      {
        id: null,
        day: "2026-12-04",
        description: "Train",
        category: "travel",
        clientId: work.clientId,
        projectId: null,
        billable: true,
        markupBasisPoints: 1_000,
        cost: { amountCents: 4_500 },
        ...more,
      },
      NOW,
    ),
  );
const list = (from = "2026-01-01", to = "2026-12-31") => work.run((tx) => listExpenses(tx, { from, to }));
const draft = () => work.run((tx) => draftInvoice(tx, ME, work.clientId));
const sheet = async (id: string) => (await work.run((tx) => sheetOf(tx, ME, id, NOW)))!;

describe("writing down an expense", () => {
  it("keeps what it was for, who pays it back and how much more", async () => {
    await save({ projectId: work.projectId });
    expect(only(await list())).toMatchObject({
      day: "2026-12-04",
      client: { name: "Harbor" },
      project: { name: "Project" },
      amountCents: 4_500,
      chargeCents: 4_950,
      drive: null,
      invoice: null,
      receipt: null,
    });
  });

  it("of the person's own is paid back by nobody, whatever was asked", async () => {
    await save({ clientId: null });
    expect(only(await list())).toMatchObject({ client: null, billable: false, chargeCents: 4_500 });
  });

  it("prices a drive, and changes it to money that was spent and back", async () => {
    const id = await save({ cost: { distanceTenths: 240 }, markupBasisPoints: 0 });
    expect(only(await list())).toMatchObject({ drive: { tenths: 240, unit: "mi", rate: 700 }, amountCents: 1_680 });
    await save({ id, cost: { amountCents: 2_000 } });
    expect(only(await list())).toMatchObject({ drive: null, amountCents: 2_000 });
    await save({ id, cost: { distanceTenths: 100 } });
    expect(only(await list())).toMatchObject({ drive: { tenths: 100 }, amountCents: 700 });
  });

  it("is refused for a day that hasn't come, and when it is gone", async () => {
    expect(await toldWhy(save({ day: "2026-12-10" }))).toMatch(/hasn't come yet/);
    const id = await save();
    await work.run((tx) => deleteExpense(tx, id));
    expect(await toldWhy(save({ id }))).toMatch(/isn't there/);
    expect(await toldWhy(work.run((tx) => deleteExpense(tx, id)))).toMatch(/isn't there/);
  });

  it("is listed for the days that were asked for, the newest first", async () => {
    await save({ description: "First", day: "2026-11-30" });
    await save({ description: "Last" });
    await save({ description: "Middle", day: "2026-12-01" });
    expect((await list()).map((row) => row.description)).toEqual(["Last", "Middle", "First"]);
    expect((await list("2026-12-01", "2026-12-31")).map((row) => row.description)).toEqual(["Last", "Middle"]);
  });
});

describe("billing expenses", () => {
  it("offers them on the client's draft beside the hours, once each", async () => {
    await work.log(1, { note: "Site" });
    await save({ projectId: work.projectId });
    await save({ cost: { distanceTenths: 240 }, description: "Drive to the front desk", markupBasisPoints: 0 });
    await save({ billable: false, description: "My own lunch", day: "2026-12-05" });
    const id = await draft();
    expect(await draft()).toBe(id);
    const { groups, subtotalCents } = await sheet(id);
    expect(
      groups.map(({ heading, lines }) => [heading, lines.map((line) => [line.description, line.amountCents])]),
    ).toEqual([
      [
        "Project",
        [
          ["Train", 4_950],
          ["Site", 10_000],
        ],
      ],
      ["Expenses", [["Drive to the front desk, 24 miles", 1_680]]],
    ]);
    expect(subtotalCents).toBe(16_630);
    expect((await list()).map((row) => row.invoice)).toEqual([
      null,
      { id, printedNumber: null },
      { id, printedNumber: null },
    ]);
  });

  it("drafts an invoice for a client with expenses and no hours", async () => {
    await save();
    expect((await sheet(await draft())).subtotalCents).toBe(4_950);
  });

  it("counts them as not billed until the invoice has its number", async () => {
    await work.log(1);
    await save({ projectId: work.projectId });
    const other = await work.run(async (tx) => only(await tx.insert(clients).values({ name: "Marsh" }).returning()));
    await save({ clientId: other.id, markupBasisPoints: 0 });
    const waiting = () => work.run(unbilledByClient);
    const open = () =>
      work.run(async (tx) => {
        const { project } = (await projectOf(tx, work.projectId))!;
        return { listed: project.unbilledCents, ...(await moneyOf(tx, project)) };
      });
    const id = await draft();
    expect(await waiting()).toMatchObject([
      { clientName: "Harbor", minutes: 60, expenses: 1, cents: 14_950 },
      { clientName: "Marsh", minutes: 0, expenses: 1, cents: 4_500 },
    ]);
    expect(await open()).toEqual({ listed: 14_950, earnedCents: 10_000, openCents: 14_950 });
    await work.run((tx) => issueInvoice(tx, ME, id, NOW));
    expect(await waiting()).toMatchObject([{ clientName: "Marsh" }]);
    expect(await open()).toEqual({ listed: 0, earnedCents: 10_000, openCents: 0 });
  });
});

it("writes a row for each expense that a spreadsheet can read", async () => {
  await save({ cost: { distanceTenths: 245 }, projectId: work.projectId });
  const id = await save({ description: "=Lunch, with them", clientId: null, category: "meals", day: "2026-12-01" });
  await work.run((tx) => putReceipt(tx, id, { name: "Lunch.pdf", bytes: new TextEncoder().encode("%PDF-1") }, NOW));
  await draft();
  expect(
    expenseCsv(await list(), "USD")
      .replace("\uFEFF", "")
      .trim()
      .split("\r\n"),
  ).toEqual([
    "Date,What for,Category,Client,Project,Distance,Unit,Rate (USD),Amount (USD),Client pays (USD),Invoice,Receipt",
    "2026-12-04,Train,Travel,Harbor,Project,24.5,miles,0.70,17.15,18.87,Draft,",
    `2026-12-01,"'=Lunch, with them",Meals,,,,,,45.00,,,Lunch.pdf`,
  ]);
});
