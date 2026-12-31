import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { testDatabase } from "@test/database";
import type { Sheet } from "@/domain/sheet";
import { Refusal } from "../action";
import { saveReport } from "../daily-reports";
import { download } from "./download";
import { books } from "./reports-fixture";
import * as paper from "./sheet-pdf";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-09T13:47:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const MANAGERS_ONLY = ["months", "unbilled", "payments", "contractors", "capacity", "client"];
const EVERYONE = ["earned", "people", "weeks", "daily"];

/** A workspace where every report has something in it, much of it not for a member. */
async function full() {
  const b = await books(d);
  await b.hour({ note: "Jordan's hour" });
  await b.hour({ minutes: 45, note: "Sam's hour" }, b.sam);
  await b.hour({ minutes: 45, workDate: "2026-12-02" }, b.sam);
  await b.hour({ minutes: 75, workDate: "2026-12-02" });
  await b.terms(b.sam, { contractor: true, payCents: 5432 });
  await b.pay(await b.invoice({ cents: 12300 }), 12300);
  const said = { did: "Sam wrote this", next: "", blocked: "" };
  await b.asSam((tx) => saveReport(tx, b.member, { day: "2026-12-09", ...said }));
  await b.run((tx) => saveReport(tx, b.owner, { day: "2026-12-09", ...said, did: "Jordan wrote this" }));
  return b;
}

const text = (sheets: Sheet[]) => JSON.stringify(sheets);

describe("a member's downloads", () => {
  test.each(MANAGERS_ONLY)("%s is refused, as a CSV and as a PDF", async (report) => {
    const b = await full();
    for (const format of ["csv", "pdf"]) {
      const asked = b.asSam((tx) => download(tx, b.member, { report, format, money: "yes" }));
      await expect(asked).rejects.toThrow(Refusal);
    }
  });

  test.each(EVERYONE)("%s has their own rows and no money, as a CSV and as a PDF", async (report) => {
    const b = await full();
    const pdf = vi.spyOn(paper, "sheetPdf").mockResolvedValue(Buffer.from(""));
    const params = { report, by: "person", money: "yes" };
    const { body } = await b.asSam((tx) => download(tx, b.member, params));
    await b.asSam((tx) => download(tx, b.member, { ...params, format: "pdf" }));

    const [sheets] = pdf.mock.calls[0] ?? [[]];
    expect(sheets.flatMap((sheet) => sheet.columns).some((column) => column.kind === "money")).toBe(false);
    for (const file of [String(body), text(sheets)]) {
      expect(file).toContain("Sam");
      for (const secret of ["Jordan", "5432", "54.32", "100.00", "10000", "123.00", "USD)", "$"]) {
        expect(file, secret).not.toContain(secret);
      }
    }
  });
});

describe("an owner's downloads", () => {
  test.each([...MANAGERS_ONLY, ...EVERYONE])("%s comes as a CSV and as a PDF that opens", async (report) => {
    const b = await full();
    const csv = await b.run((tx) => download(tx, b.owner, { report }));
    expect(csv.name).toMatch(/^[a-z]+(-[a-z0-9-]+)?\.csv$/);
    expect(String(csv.body).split("\r\n").length).toBeGreaterThan(2);
    const pdf = await b.run((tx) => download(tx, b.owner, { report, format: "pdf" }));
    expect(pdf).toMatchObject({ type: "application/pdf", name: csv.name.replace(".csv", ".pdf") });
    expect(Buffer.from(pdf.body).subarray(0, 5).toString()).toBe("%PDF-");
  });

  test("the client's file shows money only when it is asked for", async () => {
    const b = await full();
    const read = (more = {}) => b.run((tx) => download(tx, b.owner, { report: "client", ...more }));
    expect(String((await read()).body)).not.toContain("USD");
    expect(String((await read({ money: "yes" })).body)).toContain("Amount (USD)");
  });

  test("a name no report has is refused", async () => {
    const b = await books(d);
    for (const report of ["salaries", "constructor"]) {
      await expect(b.run((tx) => download(tx, b.owner, { report }))).rejects.toThrow("There is no report");
    }
  });
});
