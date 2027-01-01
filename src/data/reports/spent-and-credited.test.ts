import { ME } from "@test/at-work";
import { atSpending } from "@test/spending";
import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { parseCsv } from "@/domain/csv";
import type { Sheet } from "@/domain/sheet";
import { spanFrom } from "@/domain/span";
import { fillSample, SAMPLE_NOW, SAMPLE_TODAY } from "@/sample/fill";
import { projectsWork } from "../budgets";
import { cancelCredit, creditInvoice } from "../credits";
import { listInvoices } from "../invoices";
import { memoryStore } from "../memory";
import { business, projects, timeEntries } from "../schema";
import { entryCents, unbilledByClient } from "../unbilled";
import { accountsCsv, accountsRows } from "./accounts";
import { clientAsked, clientReport, clientsToReport } from "./client-work";
import { earnedReport } from "./earned";
import { earnings, type Earning } from "./earnings";
import { earnedAsked } from "./grouping";
import { openWorkReport } from "./open-work";
import { owedReport } from "./owed";
import { receivedReport } from "./received";

const EVER = { from: "2000-01-01", to: "2099-12-31" };
const DECEMBER = { from: "2026-12-01", to: "2026-12-31" };

const sums = (rows: Earning[]) => {
  const add = (of: "earnedCents" | "backCents" | "billedCents" | "paidCents" | "spentCents") =>
    rows.reduce((sum, row) => sum + row[of], 0);
  return [add("earnedCents"), add("backCents"), add("billedCents"), add("paidCents"), add("spentCents")];
};
const cells = (sheet: Sheet) => sheet.sections.flatMap((section) => section.rows.map((row) => row.cells));

async function begin(agreed: Parameters<typeof atSpending>[0] = {}) {
  const work = await atSpending(agreed);
  const sumsOf = async (period: typeof EVER) => sums(await work.run((tx) => earnings(tx, ME, period)));
  return { ...work, sumsOf };
}

test("what a client pays back is earned the day it was spent, before and after it is billed", async () => {
  const { spend, invoice, pay, sumsOf } = await begin();
  await spend("2026-11-30", 10_000, { markupBasisPoints: 1_000 });
  const november = { from: "2026-11-01", to: "2026-11-30" };
  expect(await sumsOf(november)).toEqual([11_000, 11_000, 0, 0, 10_000]);
  const id = await invoice("2026-12-10", { taxBasisPoints: 1_000 });
  await pay(id, 12_100, "2026-12-20");
  expect(await sumsOf(november)).toEqual([11_000, 11_000, 0, 0, 10_000]);
  expect(await sumsOf(DECEMBER)).toEqual([0, 0, 11_000, 11_000, 0]);
});

test("a cost nobody pays back is spent and earns nothing, with or without a client", async () => {
  const { spend, run } = await begin();
  await spend("2026-12-02", 4_000, { billable: false });
  await spend("2026-12-03", 6_000, { billable: false, clientId: null, projectId: null });
  const rows = await run((tx) => earnings(tx, ME, DECEMBER));
  expect(sums(rows)).toEqual([0, 0, 0, 0, 10_000]);
  expect(rows.map((row) => [row.clientName, row.projectName])).toEqual([
    ["Harbor", "Project"],
    ["Your own costs", null],
  ]);
});

test("a credit takes away from what was billed and earned on its own day, and one that is canceled doesn't", async () => {
  const { log, invoice, credit, run, sumsOf } = await begin();
  await log(1, { workDate: "2026-11-10" });
  await log(2, { workDate: "2026-11-11" });
  const id = await invoice("2026-11-20", { taxBasisPoints: 825 });
  const part = await credit(id, 10_001, "2026-12-01");
  expect(await sumsOf(DECEMBER)).toEqual([-10_001, 0, -10_001, 0, 0]);
  await credit(id, null, "2026-12-02");
  expect(await sumsOf(DECEMBER)).toEqual([-30_000, 0, -30_000, 0, 0]);
  const rows = await run((tx) => earnings(tx, ME, EVER));
  expect(sums(rows)).toEqual([0, 0, 0, 0, 0]);
  await run((tx) => cancelCredit(tx, part, new Date("2026-12-03T12:00:00Z")));
  expect(await sumsOf(EVER)).toEqual([10_001, 0, 10_001, 0, 0]);
});

test("money given back takes away from what was paid, until paid and billed are the same again", async () => {
  const { log, spend, invoice, pay, credit, back, sumsOf } = await begin();
  await log(1);
  await spend("2026-12-09", 3_333);
  const id = await invoice("2026-12-10", { taxBasisPoints: 825 });
  await pay(id, 14_433, "2026-12-11");
  expect(await sumsOf(EVER)).toEqual([13_333, 3_333, 13_333, 13_333, 3_333]);
  await credit(id, 5_000, "2026-12-12");
  expect((await sumsOf(EVER))[3]).toBe(13_333);
  await back(id, 5_413, "2027-01-05");
  const [earned, , billed, paid] = await sumsOf(EVER);
  expect([earned, billed, paid]).toEqual([8_333, 8_333, 8_333]);
  await credit(id, null, "2027-01-06");
  await back(id, 4_000, "2027-01-07");
  await back(id, 5_020, "2027-01-08");
  expect((await sumsOf(EVER)).slice(2, 4)).toEqual([0, 0]);
});

test("over all time, with credits too, what was earned is what was billed and what still can be", async () => {
  const { store } = await memoryStore();
  await store.write(fillSample);
  await store.write(async (tx) => {
    const sent = (await listInvoices(tx, SAMPLE_TODAY)).filter(({ number }) => number !== null);
    for (const [i, { id }] of sent.entries()) {
      await creditInvoice(tx, ME, id, { netCents: i ? 12_345 : null, reason: "Agreed" }, SAMPLE_NOW);
    }
  });
  const [earned = 0, , billed = 0] = sums(await store.read((tx) => earnings(tx, ME, EVER)));
  const open = (await store.read(unbilledByClient)).reduce((sum, row) => sum + row.cents, 0);
  expect(earned).toBe(billed + open);
});

test("what is left after expenses stands by project, and the client's money back isn't counted twice", async () => {
  const { log, spend, run } = await begin();
  await log(2);
  await spend("2026-12-02", 10_000, { markupBasisPoints: 1_000 });
  await spend("2026-12-03", 2_500, { billable: false, projectId: null });
  await spend("2026-12-04", 6_000, { billable: false, clientId: null, projectId: null });
  const { title, rows, left } = await run((tx) =>
    earnedReport(tx, ME, earnedAsked({ period: "this-month", by: "project" }, SAMPLE_TODAY)),
  );
  expect(title).toBe("$310 earned this month, $100 for every hour worked.");
  expect(rows.map((row) => row.name)).toEqual(["Project"]);
  expect(left?.says).toBe("$310 earned this month, less $185 spent, leaves $125.");
  expect(cells(left!.sheet)).toEqual([
    ["Project", "Harbor", 31_000, 11_000, 10_000, 21_000],
    ["No project", "Harbor", 0, null, 2_500, -2_500],
    ["Your own costs", "", 0, null, 6_000, -6_000],
  ]);
  expect(left!.sheet.total).toEqual(["In all", null, 31_000, 11_000, 18_500, 12_500]);
});

test("nothing spent, nothing said about it", async () => {
  const { log, run } = await begin();
  await log(1);
  expect((await run((tx) => earnedReport(tx, ME, earnedAsked({}, SAMPLE_TODAY)))).left).toBeNull();
});

test("an expense to pay back waits with the work, and is as old as the day it was spent", async () => {
  const { log, spend, run } = await begin();
  await log(1);
  await spend("2026-10-20", 5_000);
  await spend("2026-12-01", 7_000, { billable: false });
  const { title, sheet } = await run((tx) => openWorkReport(tx, ME, SAMPLE_TODAY));
  expect(title).toBe("$150 is not billed yet.");
  expect(cells(sheet)).toEqual([["Harbor", 60, 10_000, 5_000, null, null, 15_000]]);
});

test("a client reads the expenses they pay back, once each, and never a cost of the person's own", async () => {
  const { spend, invoice, run } = await begin();
  await spend("2026-12-01", 5_000, { description: "Billed photos" });
  await invoice("2027-01-02");
  await spend("2026-12-03", 6_000, { description: "More photos", markupBasisPoints: 1_000 });
  await spend("2026-12-04", 7_000, { billable: false, description: "Private lunch" });
  const report = (params: Record<string, string>) =>
    run(async (tx) => clientReport(tx, ME, clientAsked(params, await clientsToReport(tx), SAMPLE_TODAY)!));
  const { title, sheet } = await report({ money: "yes" });
  expect(title).toBe("0:00 for Harbor this month, worth $116.");
  expect(cells(sheet)).toEqual([
    ["2026-12-01", "Billed photos", null, 5_000],
    ["2026-12-03", "More photos", null, 6_600],
  ]);
  expect(cells((await report({})).sheet)).toEqual([]);
});

test("money to give back is listed by its invoice, and isn't taken off what others owe", async () => {
  const { log, invoice, pay, credit, run } = await begin();
  await run((tx) => tx.update(business).set({ invoicePrefix: "INV-", invoiceDigits: 5 }));
  await log(1);
  const id = await invoice("2026-11-01");
  await pay(id, 10_000, "2026-11-05");
  await credit(id, 4_000, "2026-11-06");
  await log(1);
  const other = await invoice("2026-12-01");
  await credit(other, 2_500, "2026-12-02");
  const { owed, toGiveBack } = await run((tx) => owedReport(tx, ME, SAMPLE_TODAY));
  expect(cells(owed)).toEqual([["Harbor", 7_500, null, null, null, null, 7_500]]);
  expect(cells(toGiveBack)).toEqual([["Harbor", "INV-01001", 4_000]]);
});

test("payments say how they came, and money given back is below zero", async () => {
  const { log, invoice, pay, credit, back, run } = await begin();
  await log(1);
  const id = await invoice("2026-12-01");
  await pay(id, 10_000, "2026-12-02");
  await credit(id, 4_000, "2026-12-03");
  await back(id, 4_000, "2026-12-04");
  const { title, sheet } = await run((tx) => receivedReport(tx, ME, spanFrom({}, SAMPLE_TODAY)));
  expect(title).toBe("$100 arrived this month, and you gave $40 back.");
  expect(cells(sheet)).toEqual([
    ["Harbor", "2026-12-04", "1001", "Given back, check", -4_000],
    ["Harbor", "2026-12-02", "1001", "Bank transfer", 10_000],
  ]);
  expect(sheet.total?.at(-1)).toBe(6_000);
});

test("the accountant's file has a row for a credit, money given back, an expense and a drive", async () => {
  const { log, spend, invoice, pay, credit, back, run } = await begin();
  await run((tx) => tx.update(business).set({ invoicePrefix: "INV-", distanceRate: 700 }));
  await log(1);
  await spend("2026-02-10", 5_000, { markupBasisPoints: 1_000 });
  const id = await invoice("2026-03-01", { taxBasisPoints: 1_000 });
  await pay(id, 17_050, "2026-03-20");
  await credit(id, 1_000, "2026-04-01");
  const canceled = await credit(id, 500, "2026-04-02");
  await run((tx) => cancelCredit(tx, canceled, new Date("2026-04-03T12:00:00Z")));
  await back(id, 1_100, "2026-04-05");
  await spend("2026-05-01", 0, {
    ...{ description: "To the bank", category: "driving", clientId: null, projectId: null, billable: false },
    cost: { distanceTenths: 100 },
  });
  const year = { from: "2026-01-01", to: "2026-12-31" };
  const text = accountsCsv(await run((tx) => accountsRows(tx, ME, year, SAMPLE_TODAY)));
  expect(parseCsv(text).slice(1)).toEqual([
    "2026-02-10,Expense,,INV-1001,Harbor,Photos,Something else,,,,,50.00,USD,".split(","),
    "2026-03-01,Invoice,INV-1001,,Harbor,,,,2026-03-31,155.00,15.50,170.50,USD,Paid".split(","),
    "2026-03-20,Payment,,INV-1001,Harbor,,,Bank transfer,,,,170.50,USD,".split(","),
    "2026-04-01,Credit,INV-1002,INV-1001,Harbor,Agreed,,,,-10.00,-1.00,-11.00,USD,".split(","),
    "2026-04-02,Credit,INV-1003,INV-1001,Harbor,Agreed,,,,0.00,0.00,0.00,USD,Canceled".split(","),
    "2026-04-05,Money given back,,INV-1001,Harbor,,,Check,,,,-11.00,USD,".split(","),
    ["2026-05-01", "Drive", "", "", "", "To the bank, 10 miles", "Driving", "", "", "", "", "7.00", "USD", ""],
  ]);
});

test("hours billed before they were brought in are billed once, and are never to bill or owed", async () => {
  const { log, invoice, projectId, run, sumsOf } = await begin();
  await log(1, { workDate: "2026-12-02" });
  await run((tx) => tx.update(timeEntries).set({ billedElsewhere: true }));
  await run((tx) => tx.update(projects).set({ budgetCents: 100_000 }).where(eq(projects.id, projectId)));
  const asked = earnedAsked({ from: DECEMBER.from, to: DECEMBER.to }, "2026-12-31");
  const before = await run((tx) => tx.select({ cents: entryCents }).from(timeEntries));
  const worth = before[0]!.cents;
  expect(worth).toBeGreaterThan(0);

  expect(await sumsOf(DECEMBER)).toEqual([worth, 0, worth, 0, 0]);
  const report = await run((tx) => earnedReport(tx, ME, asked));
  expect(report.sheet.about.join(" ")).toContain("billed before you brought them in");
  expect((await run((tx) => openWorkReport(tx, ME, "2026-12-31"))).open).toEqual([]);
  const [client] = await run(clientsToReport);
  const work = await run((tx) => clientReport(tx, ME, { client: client!, money: true, span: asked }));
  expect(cells(work.sheet).map((row) => row.slice(2))).toEqual([[60, worth]]);
  const budget = await run((tx) => projectsWork(tx, ME, new Date("2026-12-31T12:00:00Z"), { projectId }));
  expect(budget.get(projectId)).toMatchObject({ minutes: 60, cents: worth });

  await invoice("2026-12-31", { own: [["Advice", 5_000]] });
  expect(await sumsOf(DECEMBER)).toEqual([worth + 5_000, 0, worth + 5_000, 0, 0]);
  expect(cells((await run((tx) => owedReport(tx, ME, "2026-12-31"))).owed)[0]?.at(-1)).toBe(5_000);
  const file = await run((tx) => accountsRows(tx, ME, DECEMBER, "2026-12-31"));
  expect(file).toHaveLength(1);
});
