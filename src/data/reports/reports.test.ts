import { ME } from "@test/at-work";
import { atBilling } from "@test/billing";
import { expect, test } from "vitest";
import { parseCsv } from "@/domain/csv";
import { sheetCsv, type Sheet } from "@/domain/sheet";
import { spanFrom } from "@/domain/span";
import { fillSample, SAMPLE_TODAY } from "@/sample/fill";
import type { Tx } from "../db";
import { billPrice } from "../drafts";
import { cancelInvoice } from "../invoices";
import { memoryStore } from "../memory";
import { clients, projects } from "../schema";
import { accountsCsv, accountsRows } from "./accounts";
import { clientAsked, clientReport, clientsToReport } from "./client-work";
import { daysReport } from "./days-worked";
import { earnedReport } from "./earned";
import { earnedAsked } from "./grouping";
import { openWorkReport } from "./open-work";
import { owedReport } from "./owed";
import { receivedReport } from "./received";

const cells = (sheet: Sheet) => sheet.sections.flatMap((section) => section.rows.map((row) => row.cells));
const inSample = async <T>(work: (tx: Tx) => Promise<T>) => {
  const { store } = await memoryStore();
  await store.write(fillSample);
  return store.read(work);
};
const asked = (params: Record<string, string>) => earnedAsked(params, SAMPLE_TODAY);

test("earnings by month show work, bills and money in the month each happened", async () => {
  const { log, invoice, pay, run } = await atBilling();
  await log(2, { workDate: "2026-10-30" });
  const id = await invoice("2026-11-02", { taxBasisPoints: 1_000 });
  await pay(id, 22_000, "2026-12-05");
  const { title, rows } = await run((tx) => earnedReport(tx, ME, asked({ period: "this-year", by: "month" })));
  expect(title).toBe("$200 earned this year, $100 for every hour worked.");
  expect(rows.map((row) => [row.name, row.earnedCents, row.billedCents, row.paidCents])).toEqual([
    ["Oct 2026", 20_000, 0, 0],
    ["Nov 2026", 0, 20_000, 0],
    ["Dec 2026", 0, 0, 20_000],
  ]);
});

test("clients and projects stand with the most earned first, and both come to the same", async () => {
  const both = await inSample(async (tx) => [
    await earnedReport(tx, ME, asked({ period: "this-year", by: "client" })),
    await earnedReport(tx, ME, asked({ period: "this-year", by: "project" })),
  ]);
  const [byClient, byProject] = both.map(({ rows }) => rows.map((row) => row.earnedCents));
  expect(byClient).toEqual([...byClient!].sort((a, b) => b - a));
  const sum = (all: number[]) => all.reduce((a, b) => a + b, 0);
  expect(sum(byProject!)).toBe(sum(byClient!));
  expect(both[1]!.rows[0]).toMatchObject({ name: "Online booking", detail: "Harbor Dental" });
  expect(sheetCsv(both[1]!.sheet).split("\r\n")[0]).toContain("Project,Client,Hours,Billable hours,Earned (USD)");
});

test("a fixed price says what an hour of it came to, beside the usual rate", async () => {
  const { log, run } = await atBilling({ fixedCents: 90_000, billable: false });
  await log(7.5, { billable: false, workDate: "2026-01-05" });
  await log(4.5, { billable: false });
  const { fixed } = await run((tx) => earnedReport(tx, ME, asked({})));
  expect(cells(fixed)).toEqual([["Project", "Harbor", 90_000, 720, 7_500, 10_000]]);
  const { fixed: lastMonth } = await run((tx) => earnedReport(tx, ME, asked({ period: "last-month" })));
  expect(cells(lastMonth)).toEqual([]);
});

test("nothing earned says so", async () => {
  const { run, log } = await atBilling();
  const title = async () => (await run((tx) => earnedReport(tx, ME, asked({})))).title;
  expect(await title()).toBe("Nothing earned this month.");
  await log(1, { billable: false });
  expect(await title()).toBe("1:00 logged this month, and none of it earned money.");
});

test("work that isn't billed stands by how old it is, fixed prices by the last day worked for them", async () => {
  const { run, log, clientId } = await atBilling();
  await log(1);
  await log(2, { workDate: "2026-10-01" });
  const priced = await run(async (tx) => {
    const [project] = await tx
      .insert(projects)
      .values({ clientId, name: "Sign", fixedCents: 50_000, billable: false })
      .returning();
    return project!;
  });
  await log(3, { projectId: priced.id, billable: false, workDate: "2026-11-01" });
  const { title, attention, sheet } = await run((tx) => openWorkReport(tx, ME, SAMPLE_TODAY));
  expect(title).toBe("$800 is not billed yet.");
  expect(attention).toBe("$700 of it is over 30 days old.");
  expect(cells(sheet)).toEqual([["Harbor", 180, 10_000, 50_000, 20_000, null, 80_000]]);
});

test("with everything billed there is nothing waiting", async () => {
  const { run, log, invoice } = await atBilling();
  await log(1);
  await invoice("2026-12-09");
  const { title, sheet } = await run((tx) => openWorkReport(tx, ME, SAMPLE_TODAY));
  expect(title).toBe("Everything you have finished is on an invoice.");
  expect(cells(sheet)).toEqual([]);
});

test("what is owed stands by how late it is, and a client's usual days to pay come from paid invoices", async () => {
  const { run, log, invoice, pay } = await atBilling();
  await log(1);
  await pay(await invoice("2026-01-01"), 10_000, "2026-01-11");
  await log(1);
  await pay(await invoice("2026-02-01"), 10_000, "2026-03-13");
  await log(1);
  await pay(await invoice("2026-09-01"), 4_000, "2026-09-20");
  await log(1);
  await invoice("2026-12-01");
  const { owed, speed } = await run((tx) => owedReport(tx, ME, SAMPLE_TODAY));
  // Due October 1 with $60 left, and due December 31 with all of it.
  expect(cells(owed)).toEqual([["Harbor", 10_000, null, null, 6_000, null, 16_000]]);
  expect(cells(speed)).toEqual([["Harbor", 2, 25, 40, 1]]);
});

test("money that arrived is listed with its invoice, the newest first", async () => {
  const { run, log, invoice, pay } = await atBilling();
  await log(1);
  const id = await invoice("2026-11-01", { taxBasisPoints: 1_000 });
  await pay(id, 1_000, "2026-12-01");
  await pay(id, 10_000, "2026-12-02");
  const { title, sheet } = await run((tx) => receivedReport(tx, ME, spanFrom({}, SAMPLE_TODAY)));
  expect(title).toBe("$110 arrived this month.");
  expect(cells(sheet)).toEqual([
    ["Harbor", "2026-12-02", "1001", "Bank transfer", 10_000],
    ["Harbor", "2026-12-01", "1001", "Bank transfer", 1_000],
  ]);
  expect(sheet.total?.at(-1)).toBe(11_000);
});

const forClient = (params: Record<string, string>) => async (tx: Tx) =>
  clientReport(tx, ME, clientAsked(params, await clientsToReport(tx), SAMPLE_TODAY)!);

test("a report for a client has their work and no money, unless it is asked for", async () => {
  const { run, log } = await atBilling();
  await log(1, { note: "Call" });
  await log(1.5, { note: "", workDate: "2026-12-10" });
  const plain = await run(forClient({}));
  expect(plain.title).toBe("2:30 for Harbor this month.");
  expect(plain.sheet.title).toBe("Work for Harbor, Dec 1, 2026 to Dec 31, 2026");
  expect(cells(plain.sheet)).toEqual([
    ["2026-12-09", "Call", 60],
    ["2026-12-10", "Work", 90],
  ]);
  expect(sheetCsv(plain.sheet)).not.toContain("USD");
  const priced = await run(forClient({ money: "yes" }));
  expect(priced.title).toBe("2:30 for Harbor this month, worth $250.");
  expect(priced.sheet.total).toEqual(["All of it", null, 150, 25_000]);
});

test("the hours a client reads are the ones they are charged for", async () => {
  const { run, log } = await atBilling();
  await run((tx) => tx.update(clients).set({ roundMinutes: 30 }));
  await log(1, { minutes: 40 });
  const { sheet } = await run(forClient({ money: "yes" }));
  expect(cells(sheet)).toEqual([["2026-12-09", "Work", 60, 10_000]]);
});

test("a fixed price is one line on the day it is invoiced, and its hours carry no amount", async () => {
  const { run, log, invoice, projectId } = await atBilling({ fixedCents: 90_000, billable: false });
  await log(2, { billable: false, note: "Drew it" });
  await invoice("2026-12-11", { then: (tx) => billPrice(tx, ME, projectId), own: [["Hosting", 1_000]] });
  const { sheet } = await run(forClient({ money: "yes" }));
  expect(cells(sheet)).toEqual([
    ["2026-12-09", "Drew it", 120, null],
    ["2026-12-11", "Project", null, 90_000],
    ["2026-12-11", "Hosting", null, 1_000],
  ]);
  expect(sheet.total).toEqual(["All of it", null, 120, 91_000]);
});

test("a year says how many days were worked and how long a usual week is", async () => {
  const { run, log } = await atBilling();
  await log(3, { workDate: "2026-03-02" });
  await log(1, { workDate: "2026-03-02", billable: false });
  await log(6, { workDate: "2026-12-09" });
  const { title, sheet } = await run((tx) => daysReport(tx, ME, 2026));
  expect(title).toBe("2 days worked in 2026, and 5:00 in a usual week.");
  expect(cells(sheet)).toEqual([
    ["Mar 2026", 1, 240, 180, 240],
    ["Dec 2026", 1, 360, 360, 360],
  ]);
  expect((await run((tx) => daysReport(tx, ME, 2025))).title).toBe("No time logged in 2025.");
});

test("the accountant's file has every invoice and payment of the year, by day, and adds up", async () => {
  const { run, log, invoice, pay } = await atBilling();
  await log(1);
  const id = await invoice("2026-03-01", { taxBasisPoints: 1_000 });
  await pay(id, 11_000, "2026-03-20");
  await log(2);
  const canceled = await invoice("2026-04-01");
  await run((tx) => cancelInvoice(tx, canceled, new Date("2026-04-02T12:00:00Z")));
  await invoice("2027-01-01");
  await run((tx) => tx.update(clients).set({ name: "=Harbor" }));
  const year = { from: "2026-01-01", to: "2026-12-31" };
  const text = accountsCsv(await run((tx) => accountsRows(tx, ME, year, SAMPLE_TODAY)));
  expect(parseCsv(text)).toEqual([
    "Date,Type,Number,For invoice,Client,Description,Category,Paid by,Due date,Net,Tax,Total,Currency,Status".split(
      ",",
    ),
    "2026-03-01,Invoice,1001,,Harbor,,,,2026-03-31,100.00,10.00,110.00,USD,Paid".split(","),
    "2026-03-20,Payment,,1001,Harbor,,,Bank transfer,,,,110.00,USD,".split(","),
    "2026-04-01,Invoice,1002,,Harbor,,,,2026-05-01,0.00,0.00,0.00,USD,Canceled".split(","),
  ]);
});
