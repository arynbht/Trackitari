import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { testDatabase } from "@test/database";
import { expenses, invoices } from "@/db/schema";
import type { Sheet } from "@/domain/sheet";
import { Refusal } from "../action";
import { agedReport } from "./aged";
import { contractorsReport } from "./contractors";
import { monthsReport, twelveMonths } from "./months";
import { peopleReport } from "./people";
import { receivedReport } from "./received";
import { books, DECEMBER, TODAY } from "./reports-fixture";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const cells = (sheet: Sheet) => sheet.sections.flatMap((section) => section.rows.map((row) => row.cells));
const YEAR = twelveMonths({}, TODAY);

describe("twelve months by client", () => {
  test("adds up what was sent, before tax and less the discount, in the month it is dated", async () => {
    const b = await books(d);
    const harbor = await b.harbor();
    await b.invoice({ cents: 10000, date: "2026-11-30", discountCents: 1000, taxBasisPoints: 1000 });
    await b.invoice({ cents: 5000, date: "2026-12-01" });
    await b.invoice({ cents: 40000, date: "2026-01-01", clientId: harbor.clientId });
    await b.invoice({ cents: 777, date: "2025-12-31" });

    const { sheet, title, attention } = await b.run((tx) => monthsReport(tx, b.owner, YEAR));
    const none = Array.from({ length: 9 }, () => null);
    expect(cells(sheet)).toEqual([
      ["Harbor Dental", 40000, ...none, null, null, 40000],
      ["Test workspace client", null, ...none, 9000, 5000, 14000],
    ]);
    expect(sheet.total).toEqual(["Everyone", 40000, ...none, 9000, 5000, 54000]);
    expect(title).toBe("$540 billed in the twelve months to December 2026.");
    expect(attention).toBe("Harbor Dental is 74% of it.");
  });

  test("a credit comes off in its own month, and drafts and void invoices never count", async () => {
    const b = await books(d);
    const bill = await b.invoice({ cents: 10000, date: "2026-11-30" });
    await b.invoice({ cents: 4000, date: "2026-12-05", credits: bill });
    await b.invoice({ cents: 9999, date: "2026-12-05", sent: false });
    const gone = await b.invoice({ cents: 8888, date: "2026-12-05" });
    await b.run((tx) => tx.update(invoices).set({ voidedAt: new Date() }).where(eq(invoices.id, gone)));

    const { sheet, title } = await b.run((tx) => monthsReport(tx, b.owner, YEAR));
    expect(cells(sheet)[0]?.slice(-3)).toEqual([10000, -4000, 6000]);
    expect(title).toBe("$60 billed in the twelve months to December 2026, after $40 in credits.");
  });

  test("a fixed price counts once, on its invoice", async () => {
    const b = await books(d);
    const price = await b.project({ fixedCents: 90000 });
    await b.hour({ projectId: price });
    await b.invoice({ cents: 90000, price });

    const { sheet } = await b.run((tx) => monthsReport(tx, b.owner, YEAR));
    expect(sheet.total?.at(-1)).toBe(90000);
  });

  test("ends with the month in the address, or this one when that makes no sense", () => {
    expect(twelveMonths({ end: "2026-02" }, TODAY)).toEqual({ from: "2025-03-01", to: "2026-02-28" });
    for (const end of ["2026-13", "soon", "", ["2026-01"]]) {
      expect(twelveMonths({ end }, TODAY)).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    }
  });
});

describe("payments received", () => {
  test("lists what arrived in the chosen time, newest first, with refunds taken off", async () => {
    const b = await books(d);
    const bill = await b.invoice({ cents: 50000 });
    await b.pay(bill, 30000, "2026-12-01");
    await b.pay(bill, 20000, "2026-12-31");
    await b.pay(bill, -5000, "2026-12-31");
    await b.pay(bill, 1, "2026-11-30");

    const { sheet, title } = await b.run((tx) => receivedReport(tx, b.owner, DECEMBER));
    expect(cells(sheet).map((row) => [row[1], row[4]])).toEqual([
      ["2026-12-31", -5000],
      ["2026-12-31", 20000],
      ["2026-12-01", 30000],
    ]);
    expect(sheet.total?.at(-1)).toBe(45000);
    expect(title).toBe("$450 received this month, after $50 refunded.");
  });
});

describe("work that isn't billed yet", () => {
  test("is put in the age of the day it was worked", async () => {
    const b = await books(d);
    for (const workDate of ["2026-12-09", "2026-11-09", "2026-11-08", "2026-10-10", "2026-10-09", "2026-09-10"]) {
      await b.hour({ workDate });
    }
    await b.hour({ workDate: "2026-09-09" });

    const { sheet, title, attention } = await b.run((tx) => agedReport(tx, b.owner, TODAY));
    expect(cells(sheet)).toEqual([["Test workspace client", 20000, 20000, 20000, 10000, 70000, null]]);
    expect(title).toBe("$700 is not billed yet.");
    expect(attention).toBe("$500 of it is over 30 days old.");
  });

  test("leaves out what is on an invoice, draft or sent, and what isn't billable", async () => {
    const b = await books(d);
    await b.invoice({ cents: 10000, entries: [await b.hour()] });
    await b.invoice({ cents: 10000, entries: [await b.hour()], sent: false });
    await b.hour({ billable: false });

    const { sheet, title } = await b.run((tx) => agedReport(tx, b.owner, TODAY));
    expect(cells(sheet)).toEqual([]);
    expect(title).toBe("Everything you have finished is on an invoice.");
  });

  test("keeps hours nobody has approved apart", async () => {
    const b = await books(d);
    await b.hour();
    await b.hour({ minutes: 30 }, b.sam);

    const { sheet } = await b.run((tx) => agedReport(tx, b.owner, TODAY));
    expect(cells(sheet)).toEqual([["Test workspace client", 10000, null, null, null, 10000, 5000]]);
  });

  test("a fixed price counts once until it is invoiced, and its hours never do", async () => {
    const b = await books(d);
    const price = await b.project({ fixedCents: 90000 });
    await b.hour({ projectId: price, workDate: "2026-08-01" });
    await b.hour({ projectId: price, workDate: "2026-11-01" });
    const read = () => b.run((tx) => agedReport(tx, b.owner, TODAY));
    expect(cells((await read()).sheet)).toEqual([["Test workspace client", null, 90000, null, null, 90000, null]]);

    await b.invoice({ cents: 90000, price });
    expect(cells((await read()).sheet)).toEqual([]);
  });

  test("a fixed price nobody has logged time for counts from the day it starts", async () => {
    const b = await books(d);
    await b.project({ fixedCents: 90000, startsOn: "2026-11-01" });
    const { sheet } = await b.run((tx) => agedReport(tx, b.owner, TODAY));
    expect(cells(sheet)).toEqual([["Test workspace client", null, 90000, null, null, 90000, null]]);
  });

  test("counts expenses a client pays for", async () => {
    const b = await books(d);
    await b.run((tx) =>
      tx.insert(expenses).values({
        workspaceId: b.ws.id,
        userId: b.ws.owner,
        projectId: b.ws.projectId,
        spentOn: "2026-10-01",
        description: "Fonts",
        amountCents: 4200,
      }),
    );

    const { sheet } = await b.run((tx) => agedReport(tx, b.owner, TODAY));
    expect(cells(sheet)).toEqual([["Test workspace client", null, null, 4200, null, 4200, null]]);
  });
});

describe("each person", () => {
  test("a manager sees hours, billable share, earned and cost, and a blank where no pay is set", async () => {
    const b = await books(d);
    await b.hour({ minutes: 90 });
    await b.hour({ minutes: 60 }, b.sam);
    await b.hour({ minutes: 60, billable: false }, b.sam);
    await b.terms(b.sam, { payCents: 5500 });

    const { sheet } = await b.run((tx) => peopleReport(tx, b.owner, DECEMBER));
    expect(cells(sheet)).toEqual([
      ["Sam Whitlow", 120, 60, 50, 10000, 11000],
      ["Jordan Pike", 90, 90, 100, 15000, null],
    ]);
    expect(sheet.about.join(" ")).toContain("Nobody has set the pay of Jordan Pike");
  });

  test("a member sees only their own hours, with no money anywhere", async () => {
    const b = await books(d);
    await b.hour();
    await b.hour({ minutes: 45 }, b.sam);
    await b.terms(b.sam, { payCents: 5500 });

    const { sheet, slots } = await b.asSam((tx) => peopleReport(tx, b.member, DECEMBER));
    expect(cells(sheet)).toEqual([["Sam Whitlow", 45, 45, 100]]);
    expect(sheet.columns.some((column) => column.kind === "money")).toBe(false);
    expect(slots.flatMap((slot) => slot.blocks).every((block) => block.hourCents === null)).toBe(true);
  });
});

describe("contractors", () => {
  test("are owed all their hours at their pay, rounded once and split by project", async () => {
    const b = await books(d);
    const { projectId } = await b.harbor();
    await b.hour({ minutes: 20 }, b.sam);
    const approved = await b.hour({ minutes: 20, projectId, billable: false }, b.sam);
    await b.approve(approved);
    await b.hour({ minutes: 60, workDate: "2026-11-30" }, b.sam);
    await b.hour();
    await b.terms(b.sam, { contractor: true, payCents: 5000 });
    await b.terms(b.ws.owner, { contractor: false, payCents: 9000 });

    const { sheet, title, attention } = await b.run((tx) => contractorsReport(tx, b.owner, DECEMBER));
    expect(cells(sheet)).toEqual([
      ["Booking", "Harbor Dental", 20, 0, 1667],
      ["Project", "Test workspace client", 20, 20, 1666],
    ]);
    expect(sheet.sections[0]?.total).toEqual(["", null, 40, 20, 3333]);
    expect(title).toBe("$33.33 owed to contractors for their time this month.");
    expect(attention).toBe("$16.67 of it is for hours nobody has approved.");
  });

  test("with no pay set, what they are owed is blank and not zero", async () => {
    const b = await books(d);
    await b.hour({}, b.sam);
    await b.terms(b.sam, { contractor: true });

    const { sheet } = await b.run((tx) => contractorsReport(tx, b.owner, DECEMBER));
    expect(cells(sheet)[0]?.at(-1)).toBeNull();
    expect(sheet.sections[0]?.detail).toBe("No pay set");
  });
});

test("a member is refused every report about money", async () => {
  const b = await books(d);
  const ask = [
    b.asSam((tx) => monthsReport(tx, b.member, YEAR)),
    b.asSam((tx) => receivedReport(tx, b.member, DECEMBER)),
    b.asSam((tx) => agedReport(tx, b.member, TODAY)),
    b.asSam((tx) => contractorsReport(tx, b.member, DECEMBER)),
  ];
  for (const asked of ask) await expect(asked).rejects.toThrow(Refusal);
});

test("another workspace's money stays out", async () => {
  const [mine, theirs] = [await books(d), await books(d)];
  await theirs.hour({}, theirs.sam);
  await theirs.terms(theirs.sam, { contractor: true, payCents: 5000 });
  await theirs.pay(await theirs.invoice({ cents: 10000 }), 10000);

  const sheets = await mine.run(async (tx) => [
    await monthsReport(tx, mine.owner, YEAR),
    await receivedReport(tx, mine.owner, DECEMBER),
    await agedReport(tx, mine.owner, TODAY),
    await contractorsReport(tx, mine.owner, DECEMBER),
    await peopleReport(tx, mine.owner, DECEMBER),
  ]);
  for (const { sheet } of sheets) expect(cells(sheet), sheet.title).toEqual([]);
});
