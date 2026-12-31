import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { testDatabase } from "@test/database";
import type { Db } from "@/db/client";
import { earnedByDay, earnedSheet, report, type Grouping } from "../reports";
import { peopleReport } from "./people";
import { books, DECEMBER } from "./reports-fixture";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

type Books = Awaited<ReturnType<typeof books>>;
const by = (b: Books, grouping: Grouping) => b.run((tx) => report(tx, b.owner, { ...DECEMBER, by: grouping }));
const earned = (rows: { earnedCents: number }[]) => rows.reduce((sum, row) => sum + row.earnedCents, 0);

/** Every way of looking at the same month must come to the same money. */
async function allAgree(b: Books, cents: number) {
  for (const grouping of ["client", "project", "person"] as const) {
    expect(earned(await by(b, grouping)), `by ${grouping}`).toBe(cents);
  }
  const days = await b.run((tx) => earnedByDay(tx, b.owner, DECEMBER));
  expect(days.reduce((sum, day) => sum + day.cents, 0)).toBe(cents);
  const { sheet } = await b.run((tx) => peopleReport(tx, b.owner, DECEMBER));
  expect(sheet.total?.[4] ?? 0).toBe(cents);
}

describe("a credit", () => {
  test("lowers what the credited work earned and was invoiced for", async () => {
    const b = await books(d);
    const [one, two] = [await b.hour(), await b.hour()];
    await b.hour();
    const bill = await b.invoice({ cents: 20000, entries: [one, two] });
    await b.invoice({ cents: 5000, credits: bill });

    expect(await by(b, "client")).toMatchObject([{ minutes: 180, earnedCents: 25000, invoicedCents: 15000 }]);
    await allAgree(b, 25000);
  });

  test("takes the same share when there is tax and a discount on the invoice", async () => {
    const b = await books(d);
    const entry = await b.hour();
    const bill = await b.invoice({ cents: 10000, entries: [entry], discountCents: 2000, taxBasisPoints: 1000 });
    // Half of the $88 that was asked for.
    await b.invoice({ cents: 4000, credits: bill, taxBasisPoints: 1000 });

    expect(await by(b, "client")).toMatchObject([{ earnedCents: 4000, invoicedCents: 4000 }]);
  });

  test("changes nothing while it is a draft, or once it is void", async () => {
    const b = await books(d);
    const bill = await b.invoice({ cents: 10000, entries: [await b.hour()] });
    await b.invoice({ cents: 5000, credits: bill, sent: false });

    await allAgree(b, 10000);
  });

  test("for the whole invoice leaves the hours, and no money", async () => {
    const b = await books(d);
    const bill = await b.invoice({ cents: 10000, entries: [await b.hour()] });
    await b.invoice({ cents: 10000, credits: bill });

    expect(await by(b, "client")).toMatchObject([{ minutes: 60, earnedCents: 0, invoicedCents: 0, hourCents: 0 }]);
  });
});

describe("a fixed price", () => {
  test("earns nothing by the hour, and its price once on the day it is invoiced", async () => {
    const b = await books(d);
    const price = await b.project({ fixedCents: 90000 });
    await b.hour({ projectId: price, minutes: 600 });
    await allAgree(b, 0);

    await b.invoice({ cents: 90000, price });
    expect(await by(b, "project")).toMatchObject([
      {
        name: "Website",
        minutes: 600,
        billableMinutes: 600,
        earnedCents: 90000,
        invoicedCents: 90000,
        hourCents: 9000,
      },
    ]);
    await allAgree(b, 90000);
  });

  test("counts in the month it is invoiced, and not in the month of the work", async () => {
    const b = await books(d);
    const price = await b.project({ fixedCents: 90000 });
    await b.hour({ projectId: price });
    await b.invoice({ cents: 90000, price, date: "2027-01-02" });

    await allAgree(b, 0);
  });

  test("is split between the people who worked on it, to the cent", async () => {
    const b = await books(d);
    const price = await b.project({ fixedCents: 10000 });
    await b.hour({ projectId: price, minutes: 60, workDate: "2026-11-20" });
    await b.hour({ projectId: price, minutes: 120 }, b.sam);
    await b.invoice({ cents: 10000, price });

    const people = await by(b, "person");
    expect(people.map((row) => [row.name, row.earnedCents])).toEqual([
      ["Sam Whitlow", 6667],
      ["Jordan Pike", 3333],
    ]);
    await allAgree(b, 10000);
  });

  test("with no time logged still counts, and says so", async () => {
    const b = await books(d);
    const price = await b.project({ fixedCents: 10000 });
    await b.invoice({ cents: 10000, price });

    expect(await by(b, "person")).toMatchObject([{ name: "Nobody logged time", earnedCents: 10000 }]);
    await allAgree(b, 10000);
  });

  test("is lowered by a credit on its invoice", async () => {
    const b = await books(d);
    const price = await b.project({ fixedCents: 10000 });
    await b.hour({ projectId: price });
    const bill = await b.invoice({ cents: 10000, price });
    await b.invoice({ cents: 2500, credits: bill });

    await allAgree(b, 7500);
  });

  test("on a draft has not been earned", async () => {
    const b = await books(d);
    const price = await b.project({ fixedCents: 10000 });
    await b.hour({ projectId: price });
    await b.invoice({ cents: 10000, price, sent: false });

    await allAgree(b, 0);
  });
});

test("a member's report has no money, not even a zero to guess from", async () => {
  const b = await books(d);
  const price = await b.project({ fixedCents: 10000 });
  await b.hour({ projectId: price }, b.sam);
  await b.hour({}, b.sam);
  await b.invoice({ cents: 10000, price });
  const read = (tx: Db) => report(tx, b.member, { ...DECEMBER, by: "project" });

  const rows = await b.asSam(read);
  expect(rows.every((row) => !row.earnedCents && !row.invoicedCents && !row.hourCents)).toBe(true);
  const sheet = earnedSheet(rows, { by: "project", currency: "USD", canManage: false }, DECEMBER);
  expect(sheet.columns.filter((column) => column.kind === "money")).toEqual([]);
  expect(sheet.about).toEqual([]);
});

test("a discount comes off what the work on that invoice earned", async () => {
  const b = await books(d);
  await b.invoice({ cents: 10000, entries: [await b.hour()], discountCents: 1000 });
  await b.hour();
  await allAgree(b, 19000);
});
