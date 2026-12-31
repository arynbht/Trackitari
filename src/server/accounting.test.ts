import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { ownerOf, testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { parseCsv } from "@/domain/csv";
import { accountingCsv, accountingRows, exportAsked } from "./accounting";
import { messageFrom } from "./action";
import { saveExpense } from "./expenses";
import * as billing from "./invoices";
import { creditInvoice } from "./invoices-credits";
import { recordGivenBack, recordPayment } from "./payments";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const at = (day: string) => new Date(`${day}T15:00:00Z`);
const YEAR = { from: "2026-01-01", to: "2026-12-31" };

async function setUp() {
  const ws = await d.workspace();
  const owner = ownerOf(ws);
  const run = <T>(work: (tx: Db) => Promise<T>) => d.as(ws.owner, work);
  const spend = (amountCents: number, day: string, description = "Taxi", billable = false) =>
    run((tx) => saveExpense(tx, owner, { id: null, projectId: ws.projectId, day, description, amountCents, billable }));
  /** Sent on a day, for one line, with 10% tax. */
  const invoice = async (amountCents: number, day: string) => {
    const id = await run(async (tx) => {
      const draft = await billing.draftInvoice(tx, owner, ws.clientId, at(day), { emptyIsFine: true });
      await billing.saveLine(tx, owner, draft, { description: "Work", amountCents });
      await billing.updateDraft(tx, owner, draft, {
        termsDays: 365,
        discountCents: 0,
        taxBasisPoints: 1000,
        note: "",
      });
      return draft;
    });
    await run((tx) => billing.sendInvoice(tx, owner, id, at(day)));
    return id;
  };
  const money = (amountCents: number, receivedOn: string, note = "") => ({
    amountCents,
    receivedOn,
    note,
    method: "bank" as const,
  });
  const rows = (period = YEAR) => run((tx) => accountingRows(tx, owner, period));
  return { ws, owner, run, spend, invoice, money, rows };
}

describe("the file for accounting", () => {
  test("has a row for each invoice, credit, payment, refund and expense, by day, and adds up", async () => {
    const { owner, run, spend, invoice, money, rows } = await setUp();
    await spend(4500, "2026-02-01");
    const id = await invoice(100_000, "2026-03-01");
    await run((tx) => recordPayment(tx, owner, id, money(110_000, "2026-03-20", "Wire 77"), at("2026-03-20")));
    await run((tx) => creditInvoice(tx, owner, id, { netCents: 20_000, reason: "Too much" }, at("2026-04-01")));
    await run((tx) => recordGivenBack(tx, owner, id, money(22_000, "2026-04-02"), at("2026-04-02")));

    const all = await rows();
    expect(all).toMatchObject([
      { Date: "2026-02-01", Type: "Expense", Description: "Taxi", Total: "45.00", Status: "Not billed" },
      {
        Date: "2026-03-01",
        Type: "Invoice",
        Number: "INV-0001",
        Net: "1000.00",
        Tax: "100.00",
        Total: "1100.00",
        Currency: "USD",
        Status: "Paid",
      },
      { Date: "2026-03-20", Type: "Payment", "For invoice": "INV-0001", Total: "1100.00", Method: "Bank transfer" },
      {
        Date: "2026-04-01",
        Type: "Credit note",
        Number: "INV-0002",
        "For invoice": "INV-0001",
        Description: "Too much",
        Net: "-200.00",
        Tax: "-20.00",
        Total: "-220.00",
      },
      { Date: "2026-04-02", Type: "Refund", "For invoice": "INV-0001", Total: "-220.00" },
    ]);
    const sum = (...types: string[]) =>
      all.filter((row) => types.includes(row.Type)).reduce((total, row) => total + Number(row.Total), 0);
    // What was asked for after the credit is what is left after the refund.
    expect(sum("Invoice", "Credit note")).toBe(sum("Payment", "Refund"));
  });

  test("a voided invoice keeps its number at nothing, and a draft isn't there", async () => {
    const { ws, owner, run, spend, invoice, rows } = await setUp();
    const id = await invoice(5000, "2026-03-01");
    await run((tx) => billing.voidInvoice(tx, owner, id, "Wrong client", at("2026-05-01")));
    await spend(900, "2026-03-02", "Stamps", true);
    await run((tx) => billing.draftInvoice(tx, owner, ws.clientId, at("2026-03-03")));
    expect(await rows()).toMatchObject([
      { Number: "INV-0001", Net: "0.00", Tax: "0.00", Total: "0.00", Status: "Void" },
      { Type: "Expense", "For invoice": null, Status: "Not billed yet" },
    ]);
  });

  test("takes the first and the last day along, and nothing outside them", async () => {
    const { spend, rows } = await setUp();
    for (const day of ["2026-01-31", "2026-02-01", "2026-02-28", "2026-03-01"]) await spend(100, day);
    const february = await rows({ from: "2026-02-01", to: "2026-02-28" });
    expect(february.map((row) => row.Date)).toEqual(["2026-02-01", "2026-02-28"]);
  });

  test("opens as a table, and words that look like a formula stay words", async () => {
    const { spend, rows } = await setUp();
    expect(accountingCsv([{ Date: "2026-02-01", Type: "Credit", Client: "-1", Total: "-940.00" }])).toContain(
      "2026-02-01,Credit,,,'-1,,,,,,-940.00,,,\r\n",
    );
    await spend(100, "2026-02-01", '=HYPERLINK("https://evil.example")');
    const [head, row] = parseCsv(accountingCsv(await rows()));
    expect(head).toHaveLength(14);
    expect(row).toHaveLength(14);
    expect(row![head!.indexOf("Description")]).toBe(`'=HYPERLINK("https://evil.example")`);
  });

  test("is for owners and managers, and holds only their own workspace", async () => {
    const { ws, owner, spend } = await setUp();
    await spend(100, "2026-02-01");
    const userId = await d.join(ws.id, "member");
    const member = { ...owner, userId, role: "member" as const, canManage: false };
    const asMember = (who: typeof owner) => d.as(userId, (tx) => accountingRows(tx, who, YEAR));
    await expect(asMember(member).catch((error) => messageFrom(error))).resolves.toMatch(/Only owners and managers/);
    // Even when the app believes they are a manager, the database gives them no one's money.
    expect((await asMember({ ...owner, userId })).filter((row) => row.Type !== "Expense")).toEqual([]);
    const other = await d.workspace();
    expect(await d.as(other.owner, (tx) => accountingRows(tx, ownerOf(other), YEAR))).toEqual([]);
  });
});

test("the days asked for have to be two real days in order", () => {
  expect(exportAsked(YEAR)).toEqual(YEAR);
  expect(exportAsked({ from: "2026-02-30", to: "2026-03-01" })).toBeNull();
  expect(exportAsked({ from: "2026-03-02", to: "2026-03-01" })).toBeNull();
  expect(exportAsked({ from: "2026-03-02" })).toBeNull();
});
