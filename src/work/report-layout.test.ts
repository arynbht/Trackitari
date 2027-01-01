import { PDFDocument } from "pdf-lib";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Sheet } from "@/domain/sheet";
import { MARGIN, paperFor, type Page, type Placed } from "./invoice-layout";
import { layOutReport, turned } from "./report-layout";
import { reportPdf } from "./report-pdf";

const font = (weight: string) => readFileSync(new URL(`../ui/fonts/SchibstedGrotesk-${weight}.ttf`, import.meta.url));
const FONTS = { regular: font("Regular"), bold: font("Bold") };
const FROM = { name: "Pike Software", address: "18 Example Street" };

const row = (note: string, i = 0) => ({ key: `${i}`, cells: ["2026-12-09", note, 90, 12_000] });
const SHEET: Sheet = {
  title: "Work for Harbor Dental, Dec 1, 2026 to Dec 31, 2026",
  about: ["Amounts are before tax."],
  file: "Work for Harbor Dental",
  days: ["2026-12-01", "2026-12-31"],
  currency: "USD",
  groups: ["Project", "Task"],
  columns: [
    { name: "Day", kind: "date" },
    { name: "What was done", kind: "text" },
    { name: "Hours", kind: "hours" },
    { name: "Amount", kind: "money" },
  ],
  sections: [{ group: ["Online booking", "Reminders"], rows: [row("Sent the first texts")] }],
  total: ["Total", null, 90, 12_000],
};

/** Every letter is as wide as half its size. */
const widthOf = (text: string, size: number) => (text.length * size) / 2;
const pagesOf = (sheet: Sheet): Page[] => {
  const paper = turned(sheet, paperFor(sheet.currency));
  return layOutReport(sheet, FROM, { widthOf, paper });
};
type Words = Extract<Placed, { kind: "text" }>;
const wordsOn = (page: Page | undefined) => (page ?? []).filter((placed): placed is Words => placed.kind === "text");
const said = (page: Page | undefined) => wordsOn(page).map(({ text }) => text);

describe("a report on paper", () => {
  it("says whose it is, what it is about, and every figure", () => {
    const text = said(pagesOf(SHEET)[0]).join(" ");
    for (const words of [
      "Pike Software",
      "Online booking, Reminders",
      "Dec 9",
      "Sent the first texts",
      "1:30",
      "$120",
    ]) {
      expect(text).toContain(words);
    }
  });

  it("ends every amount at the right edge", () => {
    const amounts = wordsOn(pagesOf(SHEET)[0]).filter(({ text }) => text === "$120");
    expect(amounts).toHaveLength(2);
    for (const { x, text, size } of amounts) expect(x + widthOf(text, size)).toBeCloseTo(612 - MARGIN);
  });

  it("names its columns again on every page, and numbers the pages", () => {
    const rows = Array.from({ length: 90 }, (_, i) => row(`Line ${i}`, i));
    const pages = pagesOf({ ...SHEET, sections: [{ group: ["", ""], rows }] });
    expect(pages.length).toBeGreaterThan(1);
    pages.forEach((page, i) => {
      expect(said(page)).toContain("Amount");
      expect(said(page)).toContain(`Pike Software, page ${i + 1} of ${pages.length}`);
    });
    expect(pages.flatMap(said).filter((text) => text.startsWith("Line "))).toHaveLength(90);
  });

  it("turns the page on its side for many columns, and keeps inside it", () => {
    const columns = Array.from({ length: 8 }, (_, i) => ({ name: `Column ${i}`, kind: "money" as const }));
    const wide = {
      ...SHEET,
      columns,
      total: undefined,
      sections: [{ group: [], rows: [{ key: "a", cells: columns.map(() => 1_234_567) }] }],
    };
    expect(turned(wide, paperFor("USD"))).toEqual({ width: 792, height: 612 });
    for (const { x, text, size } of wordsOn(pagesOf(wide)[0])) {
      expect(x).toBeGreaterThanOrEqual(MARGIN - 0.01);
      expect(x + widthOf(text, size)).toBeLessThanOrEqual(792 - MARGIN + 0.01);
    }
  });

  it("is a file with the report's title", async () => {
    const pdf = await PDFDocument.load(await reportPdf(SHEET, FROM, FONTS));
    expect(pdf.getTitle()).toBe(SHEET.title);
    expect(pdf.getPageCount()).toBe(1);
  });

  it("names the letter when the font can't draw one", async () => {
    const sheet = { ...SHEET, title: "Work for 漢" };
    await expect(reportPdf(sheet, FROM, FONTS)).rejects.toThrow("The report's font can't draw “漢”.");
  });
});
