import { describe, expect, it } from "vitest";
import type { InvoiceSheet, SheetLine } from "@/data/invoice-sheet";
import { layOut, MARGIN, paperFor, type Page, type Placed } from "./invoice-layout";

type Text = Extract<Placed, { kind: "text" }>;

const widthOf = (text: string, size: number) => text.length * size * 0.5;
const paper = paperFor("USD");

const line = (id: number, workDate: string, description: string, minutes: number): SheetLine => ({
  id: String(id),
  workDate,
  description,
  minutes,
  rateCents: 12_000,
  amountCents: minutes * 200,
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
  from: { name: "Pike Software", address: "18 Example Street\nSpringfield" },
  to: { name: "Harbor Dental", address: "4 Sample Road\nSpringfield" },
  groups: [
    {
      heading: "Booking page",
      amountCents: 237_000,
      lines: [
        line(1, "2026-12-08", "Booking page shows open times only", 390),
        line(2, "2026-12-09", "Stopped two people booking the same slot", 315),
        line(3, "2026-12-10", "Text reminders the day before", 480),
      ],
    },
  ],
  subtotalCents: 237_000,
  discountCents: 0,
  taxBasisPoints: 0,
  taxCents: 0,
  totalCents: 237_000,
  credits: [],
  payments: [],
  balanceCents: 237_000,
  note: "",
  payTo: [
    ["Account name", "Pike Software"],
    ["Bank", "First Example Bank"],
    ["Routing number", "000 000 000"],
    ["Account number", "0000 1234"],
    ["Account type", "Business checking"],
  ],
  payNote: "",
  emailedAt: null,
};

const textsOf = (page: Page) => page.filter((placed): placed is Text => placed.kind === "text");
/** Top to bottom, then left to right, as a person reads it. */
const read = (page: Page) =>
  textsOf(page)
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((placed) => placed.text);
const rightOf = (placed: Text) => placed.x + widthOf(placed.text, placed.size);
const find = (pages: Page[], text: string) => {
  const found = pages.flatMap(textsOf).find((placed) => placed.text === text);
  if (!found) throw new Error(`"${text}" is not on the invoice`);
  return found;
};
const pageWith = (pages: Page[], text: string) => pages.findIndex((page) => textsOf(page).some((p) => p.text === text));

function expectInsideMargins(pages: Page[]) {
  for (const placed of pages.flat()) {
    const width = placed.kind === "text" ? widthOf(placed.text, placed.size) : placed.width;
    const above = placed.kind === "text" ? placed.size : 0;
    const below = placed.kind === "text" ? placed.size * 0.25 : placed.thickness;
    expect(placed.x).toBeGreaterThanOrEqual(MARGIN);
    expect(placed.x + width).toBeLessThanOrEqual(paper.width - MARGIN + 0.001);
    expect(placed.y - above).toBeGreaterThanOrEqual(MARGIN);
    expect(placed.y + below).toBeLessThanOrEqual(paper.height - MARGIN + 0.001);
  }
}

const lay = (changes: Partial<InvoiceSheet> = {}) => layOut({ ...SHEET, ...changes }, { widthOf, paper });

describe("an invoice on paper", () => {
  it("says what the screen says, in the order of the drawing", () => {
    const pages = lay();
    expect(pages).toHaveLength(1);
    expect(read(pages[0]!)).toEqual([
      ...["Pike Software", "For Harbor Dental", "Invoice", "1042"],
      ...["18 Example Street", "4 Sample Road", "Dated", "Dec 31, 2026"],
      ...["Springfield", "Springfield", "Due", "Jan 14, 2027"],
      ...["Booking page", "$2,370"],
      ...["Dec 8", "Booking page shows open times only", "6:30 at $120", "$780"],
      ...["Dec 9", "Stopped two people booking the same slot", "5:15 at $120", "$630"],
      ...["Dec 10", "Text reminders the day before", "8:00 at $120", "$960"],
      ...["Total", "$2,370"],
      "How to pay",
      "By bank transfer, by January 14. Please put the reference on it.",
      ...["Account name", "Bank", "Reference"],
      ...["Pike Software", "First Example Bank", "Invoice 1042"],
      ...["Routing number", "Account number", "Account type"],
      ...["000 000 000", "0000 1234", "Business checking"],
    ]);
  });

  it("shows the discount, tax, payments, what is left and both notes", () => {
    const [page] = lay({
      discountCents: 10_000,
      taxBasisPoints: 825,
      taxCents: 18_728,
      totalCents: 245_728,
      payments: [{ id: "p", amountCents: 100_000, receivedOn: "2027-01-05", method: "bank", note: "By cheque" }],
      balanceCents: 145_728,
      note: "Thank you for December.",
      payNote: "Cheques are fine too.",
    });
    const said = read(page!).join(" | ");
    expect(said).toContain(
      "Subtotal | $2,370 | Discount | -$100 | Tax 8.25% | $187.28 | Total | $2,457.28 | " +
        "Paid Jan 5, 2027 | -$1,000 | By cheque | Balance due | $1,457.28 | Thank you for December. | How to pay",
    );
    expect(said).toMatch(/Business checking \| Cheques are fine too\.$/);
  });

  it("shows credits, how money came when it wasn't a transfer, and what was given back", () => {
    const paid = { id: "p", receivedOn: "2027-01-05", method: "check", note: "Number 12" } as const;
    const sheet = {
      credits: [{ id: "c", printedNumber: "INV-1043", totalCents: 20_000 }],
      payments: [
        { ...paid, amountCents: 237_000 },
        { ...paid, id: "q", receivedOn: "2027-01-09", method: "bank" as const, note: "", amountCents: -5_000 },
      ],
    };
    const said = read(lay({ ...sheet, balanceCents: -15_000 })[0]!).join(" | ");
    expect(said).toContain("INV-1043 | -$200 | Paid Jan 5, 2027 | -$2,370 | Check, Number 12");
    expect(said).toContain("$50");
    expect(said).toContain("Paid too much | $150");
    expectInsideMargins(lay({ ...sheet, balanceCents: -15_000 }));
    expect(read(lay({ ...sheet, balanceCents: 0 })[0]!).join(" | ")).toContain("Balance due | $0");
  });

  it("names a credit, and the invoice it is for, and never asks for money", () => {
    const [page] = lay({
      printedNumber: "INV-1043",
      creditFor: { id: "i", printedNumber: "INV-1042" },
      state: "credited",
      payTo: [],
      balanceCents: 0,
    });
    const said = read(page!);
    expect(said.slice(2, 4)).toEqual(["Credit", "INV-1043"]);
    expect(said.join(" | ")).toContain("Invoice | INV-1042");
    expect(said).toContain("Total credit");
    expect(said).not.toContain("How to pay");
  });

  it("starts the words of a credit at the edge, as it has no days", () => {
    const words = { ...line(1, "2026-12-08", "The tablet went back", 1), workDate: null };
    const pages = lay({ groups: [{ heading: "", amountCents: 100, lines: [words] }] });
    expect(find(pages, "The tablet went back").x).toBe(MARGIN);
  });

  it("uses the printed number everywhere", () => {
    const pages = lay({ printedNumber: "INV-0042", groups: [{ heading: "", amountCents: 1, lines: many }] });
    expect(read(pages[0]!)).toContain("INV-0042");
    expect(pages.flatMap(read)).toContain("Invoice INV-0042");
    expect(read(pages[0]!).at(-1)).toBe(`Invoice INV-0042, page 1 of ${pages.length}`);
  });

  it("ends every amount at the same right edge", () => {
    const pages = lay({ discountCents: 10_000, totalCents: 227_000, balanceCents: 227_000 });
    const amounts = pages.flatMap(textsOf).filter((p) => /^-?\$[\d,.]+$/.test(p.text));
    expect(amounts).toHaveLength(7);
    for (const amount of [...amounts, find(pages, "Jan 14, 2027"), find(pages, "1042")]) {
      expect(rightOf(amount)).toBeCloseTo(paper.width - MARGIN);
    }
  });

  it("never breaks a large total in two", () => {
    const pages = lay({ currency: "CAD", totalCents: 1_234_567_890 });
    expect(read(pages[0]!)).toContain("CA$12,345,678.90");
    expectInsideMargins(pages);
  });

  it("places nothing outside the margins", () => {
    expectInsideMargins(lay({ note: "Thank you" }));
  });

  it("says that a canceled invoice is canceled, and does not ask for money", () => {
    const said = read(lay({ state: "canceled" })[0]!);
    expect(said[0]).toBe("Canceled");
    expect(said.join(" ")).not.toContain("Please put the reference");
  });

  it("does not ask for money that has arrived", () => {
    const said = read(lay({ state: "paid", balanceCents: 0 })[0]!).join(" ");
    expect(said).not.toContain("Please put the reference");
  });

  it("has no How to pay when there is nothing to say about paying", () => {
    expect(read(lay({ payTo: [] })[0]!)).not.toContain("How to pay");
  });

  it("prints the currency code where the font has no sign for it", () => {
    expect(read(lay({ currency: "ILS" })[0]!)).toContain("ILS\u00a02,370");
    expect(read(lay({ currency: "PHP" })[0]!)).toContain("PHP\u00a02,370");
  });

  it("is on US Letter for US and Canadian dollars, and A4 for the rest", () => {
    expect(paperFor("CAD")).toEqual(paperFor("USD"));
    expect(paper).toEqual({ width: 612, height: 792 });
    expect(paperFor("EUR")).toEqual({ width: 595.28, height: 841.89 });
  });
});

const LONG = "Moved the booking page to the new calendar and checked every open slot again ".repeat(3).trim();
const many = Array.from({ length: 120 }, (_, i) => line(i, "2026-12-08", `Line ${i} ${LONG}`, 60));
const long = () => lay({ groups: [{ heading: "Booking page", amountCents: 1_440_000, lines: many }] });

describe("a long invoice", () => {
  it("wraps long words inside their column", () => {
    const word = "a".repeat(300);
    const pages = lay({
      from: { name: word, address: word },
      to: { name: word, address: word },
      groups: [{ heading: word, amountCents: 100, lines: [line(1, "2026-12-08", word, 60)] }],
      note: word,
      payTo: [["Account number", word]],
      payNote: word,
    });
    expectInsideMargins(pages);
    const pieces = pages.flatMap(textsOf).filter((p) => /^a+$/.test(p.text));
    expect(pieces.map((p) => p.text).join("").length).toBe(word.length * 9);
    const description = pieces.find((p) => p.x > MARGIN && p.x < 150)!;
    expect(rightOf(description)).toBeLessThan(find(pages, "1:00 at $120").x);
  });

  it("runs over as many pages as it needs, and numbers each one", () => {
    const pages = long();
    expect(pages.length).toBeGreaterThan(2);
    pages.forEach((page, i) => expect(read(page).at(-1)).toBe(`Invoice 1042, page ${i + 1} of ${pages.length}`));
    expectInsideMargins(pages);
  });

  it("never cuts a line off between two pages", () => {
    const pages = long();
    for (let i = 0; i < 120; i++) {
      const page = pages.find((p) => textsOf(p).some((t) => t.text.startsWith(`Line ${i} `)))!;
      const first = textsOf(page).find((t) => t.text.startsWith(`Line ${i} `))!;
      const column = textsOf(page).filter((t) => t.x === first.x && t.y >= first.y);
      const words = column.sort((a, b) => a.y - b.y).map((t) => t.text);
      expect(words.join(" ")).toContain(`Line ${i} ${LONG}`);
    }
  });

  it("keeps a heading with its first line, and How to pay whole, wherever the page ends", () => {
    for (let count = 1; count <= 60; count++) {
      const lines = many.slice(0, count).map((l, i) => ({ ...l, description: `Line ${i}` }));
      const pages = lay({
        groups: [
          { heading: "Booking page", amountCents: 100, lines },
          { heading: "Reminders", amountCents: 100, lines: [line(900, "2026-12-09", "First reminder", 60)] },
        ],
      });
      expect(pageWith(pages, "Reminders")).toBe(pageWith(pages, "First reminder"));
      const pay = pageWith(pages, "How to pay");
      expect(pageWith(pages, "Business checking")).toBe(pay);
      expect(pageWith(pages, "Account name")).toBe(pay);
    }
  });
});
