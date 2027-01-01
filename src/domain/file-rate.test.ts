import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";
import { rateReader } from "./file-rate";
import { guessColumns, needsDayFirst, readRows } from "./import-rows";

const rateOf = (length: string, minutes: number, amount: string) =>
  rateReader(
    [
      ["Length", "Amount"],
      [length, amount],
    ],
    { length: 0, amount: 1 },
  )([length, amount], minutes, []).rateCents;

describe("the rate behind an amount", () => {
  it.each([
    ["1:30:00", 90, "127.50", 8500],
    ["1:30:20", 90, "150.56", 10000],
    ["0:00:10", 1, "0.28", 10000],
    ["0:07:00", 7, "9.33", 8000],
    ["0.33", 20, "33.33", 10000],
    ["8", 480, "1000", 12500],
    ["3", 180, "100", 3333],
  ])("for %s (%i minutes) at %s", (length, minutes, amount, cents) => {
    expect(rateOf(length, minutes, amount)).toBe(cents);
  });
});

function fileFrom(name: string, columns = {}) {
  const cells = parseCsv(readFileSync(`test/exports/${name}.csv`, "utf8"));
  const found = { ...guessColumns(cells[0] ?? []), ...columns };
  expect(needsDayFirst(cells, found)).toBe("no");
  return readRows(cells, found, { dayFirst: false });
}

describe("files as other trackers write them", () => {
  it("takes Toggl's amount over its time to the second", () => {
    expect(fileFrom("toggl")).toMatchObject([
      { note: "Cover", minutes: 90, rateCents: 8000, currency: "USD" },
      { note: 'Spine, and "back"', minutes: 7, rateCents: 8000 },
      { note: "Planning", billable: false, rateCents: null, currency: null },
    ]);
  });

  it("takes Harvest's billable rate, and not what the hour cost", () => {
    expect(fileFrom("harvest")).toMatchObject([
      { note: "Cover", minutes: 80, rateCents: 9550, currency: "USD", billed: true },
      { note: "Spine", minutes: 120, rateCents: null, currency: null, billed: false },
    ]);
  });

  it("takes Clockify's billable rate", () => {
    expect(fileFrom("clockify")).toMatchObject([
      { date: "2026-10-15", start: 540, minutes: 90, rateCents: 8500, currency: "USD" },
      { date: "2026-10-16", start: 780, minutes: 60, billable: false, rateCents: null },
    ]);
  });

  it("reads European days, hours and amounts", () => {
    const columns = { date: 0, client: 1, project: 2, note: 3, length: 4, rate: 5 };
    expect(fileFrom("european", columns)).toMatchObject([
      { date: "2026-12-09", minutes: 90, rateCents: 108050, currency: "EUR" },
      { date: "2026-12-10", note: "Rücken", minutes: 90, rateCents: 8000, currency: "EUR" },
    ]);
  });
});

it("says when a rate can't be read, and never makes one up", () => {
  const header = ["Date", "Client", "Hours", "Rate"];
  const rows = ["a lot", "-5", "-", ""].map((rate) => ["2026-10-01", "Harbor", "1", rate]);
  expect(readRows([header, ...rows], guessColumns(header), { dayFirst: false })).toMatchObject([
    { problems: ["“a lot” isn't an amount"] },
    { problems: ["“-5” isn't an amount"] },
    { rateCents: null },
    { rateCents: null },
  ]);
});
