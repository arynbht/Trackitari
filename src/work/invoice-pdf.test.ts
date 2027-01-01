import { PDFDict, PDFDocument, PDFName } from "pdf-lib";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { InvoiceSheet } from "@/data/invoice-sheet";
import { Refusal } from "@/data/refusal";
import { invoicePdf } from "./invoice-pdf";

const font = (weight: string) => readFileSync(new URL(`../ui/fonts/SchibstedGrotesk-${weight}.ttf`, import.meta.url));
const FONTS = { regular: font("Regular"), bold: font("Bold") };

const line = (description: string, id = "line") => ({
  id,
  workDate: "2026-12-08",
  description,
  minutes: 60,
  rateCents: 12_000,
  amountCents: 12_000,
});

const SHEET: InvoiceSheet = {
  id: "invoice-id",
  clientId: "client-id",
  state: "draft",
  number: 1042,
  printedNumber: "1042",
  issueDate: "2026-12-31",
  dueDate: "2027-01-14",
  termsDays: 14,
  currency: "USD",
  from: { name: "Pike Software", address: "18 Example Street" },
  to: { name: "Harbor Dental", address: "4 Sample Road" },
  groups: [{ heading: "Booking page", amountCents: 12_000, lines: [line("Booking page")] }],
  subtotalCents: 12_000,
  discountCents: 0,
  taxBasisPoints: 0,
  taxCents: 0,
  totalCents: 12_000,
  credits: [],
  payments: [],
  balanceCents: 12_000,
  note: "",
  payTo: [["Account number", "0000 1234"]],
  payNote: "",
  emailedAt: null,
};

const saved = async (changes: Partial<InvoiceSheet> = {}) =>
  PDFDocument.load(await invoicePdf({ ...SHEET, ...changes }, FONTS));

describe("the PDF of an invoice", () => {
  it("is titled with the invoice's number", async () => {
    expect((await saved()).getTitle()).toBe("Invoice 1042");
  });

  it("carries both of its fonts inside it", async () => {
    const objects = (await saved()).context.enumerateIndirectObjects();
    const embedded = objects.filter(([, object]) => object instanceof PDFDict && object.has(PDFName.of("FontFile2")));
    expect(embedded).toHaveLength(2);
  });

  it("has every page of a long invoice", async () => {
    const lines = Array.from({ length: 120 }, (_, i) => line(`Line ${i}`, String(i)));
    const pdf = await saved({ groups: [{ heading: "Booking page", amountCents: 12_000, lines }] });
    expect(pdf.getPageCount()).toBeGreaterThan(2);
  });

  it.each([
    ["USD", 612, 792],
    ["CAD", 612, 792],
    ["EUR", 595.28, 841.89],
    ["GBP", 595.28, 841.89],
  ])("in %s is on paper %d by %d points", async (currency, width, height) => {
    expect((await saved({ currency })).getPage(0).getSize()).toEqual({ width, height });
  });

  it("draws names and signs from around the world", async () => {
    const to = { name: "Łukasz & Zoë", address: "Prices in € and £\r\n\tsecond\u202fline" };
    for (const currency of ["EUR", "INR", "ILS", "PHP", "CHF"]) {
      await expect(invoicePdf({ ...SHEET, currency, to }, FONTS)).resolves.toBeInstanceOf(Uint8Array);
    }
  });

  it.each([
    ["a line", { groups: [{ heading: "", amountCents: 1, lines: [line("Menu 漢 page")] }] }, "漢"],
    ["the client's name", { to: { name: "Cafe 😀", address: "" } }, "😀"],
    ["how to pay", { payNote: "Send ₪ only" }, "₪"],
  ])("is refused, naming the letter, when the font can't draw one in %s", async (_, changes, letter) => {
    const made = invoicePdf({ ...SHEET, ...changes }, FONTS);
    await expect(made).rejects.toThrow(Refusal);
    await expect(made).rejects.toThrow(`The invoice's font can't draw “${letter}”. Take it out and try again.`);
  });
});
