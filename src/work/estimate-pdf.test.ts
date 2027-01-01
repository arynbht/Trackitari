import { PDFDocument } from "pdf-lib";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { EstimateSheet } from "@/data/estimate-sheet";
import { layOutEstimate } from "./estimate-layout";
import { estimatePdf } from "./estimate-pdf";

const font = (weight: string) => readFileSync(new URL(`../ui/fonts/SchibstedGrotesk-${weight}.ttf`, import.meta.url));
const FONTS = { regular: font("Regular"), bold: font("Bold") };

const line = (description: string) => ({
  id: description,
  description,
  minutes: 60,
  rateCents: 12_000,
  amountCents: 12_000,
});

const SHEET: EstimateSheet = {
  id: "estimate-id",
  clientId: "client-id",
  state: "waiting",
  number: 101,
  issueDate: "2026-12-09",
  validUntil: "2027-01-15",
  title: "Spring menu",
  currency: "USD",
  from: { name: "Pike Software", address: "18 Example Street" },
  to: { name: "Marsh Bakery", address: "4 Sample Road" },
  lines: [line("Design"), { ...line("Photos"), minutes: null, rateCents: null, amountCents: 20_000 }],
  totalMinutes: 60,
  totalCents: 32_000,
  note: "Two rounds of changes are included.",
  emailedAt: null,
  answeredAt: null,
  project: null,
  deposit: null,
  depositOff: null,
  versionOf: null,
  replacedBy: null,
};

const wordsOn = (sheet: EstimateSheet) =>
  layOutEstimate(sheet, { widthOf: (text, size) => text.length * size * 0.5, paper: { width: 612, height: 792 } })
    .flat()
    .flatMap((placed) => (placed.kind === "text" ? [placed.text] : []));

it("prints who it is from and for, each line, the total, the note and how long it holds", () => {
  expect(wordsOn(SHEET)).toEqual(
    expect.arrayContaining([
      "Pike Software",
      "For Marsh Bakery",
      "101",
      "Dec 9, 2026",
      "Spring menu",
      "Design",
      "1:00 at $120",
      "$200",
      "$320",
      "Two rounds of changes are included.",
      "This estimate holds until Jan 15, 2027.",
    ]),
  );
});

it("says nothing about a last day when there is none", () => {
  expect(wordsOn({ ...SHEET, validUntil: null }).join(" ")).not.toContain("holds until");
});

it("is a PDF named for its number, on as many pages as its lines take", async () => {
  const lines = Array.from({ length: 50 }, (_, i) => line(`Part ${i}`));
  const pdf = await PDFDocument.load(await estimatePdf({ ...SHEET, lines }, FONTS));
  expect(pdf.getTitle()).toBe("Estimate 101");
  expect(pdf.getPageCount()).toBeGreaterThan(1);
  expect(wordsOn({ ...SHEET, lines })).toContain("Estimate 101, page 1 of 2");
});

it("is refused, naming the letter, when the font can't draw one", async () => {
  await expect(estimatePdf({ ...SHEET, title: "Menu 漢" }, FONTS)).rejects.toThrow(
    "The estimate's font can't draw “漢”. Take it out and try again.",
  );
});
