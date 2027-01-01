/** Where everything on an invoice goes on paper. Other papers are laid out with the same parts. Points, with y measured down from the top of the page. */
import type { InvoiceSheet, SheetGroup, SheetLine } from "@/data/invoice-sheet";
import { asksForMoney } from "@/domain/invoice-state";
import { formatMoney } from "@/domain/money";
import { howItCame } from "@/domain/paid-by";
import { formatDate, formatMinutes } from "@/domain/time";

export type Paper = { width: number; height: number };
export type WidthOf = (text: string, size: number, bold: boolean) => number;

export type Style = { size: number; bold: boolean; tone: "ink" | "sub" };
export type Placed =
  | ({ kind: "text"; x: number; y: number; text: string } & Style)
  | { kind: "rule"; x: number; y: number; width: number; thickness: number };
export type Page = Placed[];

export const MARGIN = 48;
const FOOTER = 22;
const GAP = 9;

const LETTER: Paper = { width: 612, height: 792 };
const A4: Paper = { width: 595.28, height: 841.89 };

export const paperFor = (currency: string): Paper => (currency === "USD" || currency === "CAD" ? LETTER : A4);

export const BODY: Style = { size: 10.5, bold: false, tone: "ink" };
export const STRONG: Style = { ...BODY, bold: true };
export const QUIET: Style = { ...BODY, tone: "sub" };
const SMALL: Style = { ...QUIET, size: 9 };
export const HEADING: Style = { ...STRONG, size: 12 };
export const BIG: Style = { ...STRONG, size: 19 };

/** A strip across the page that is never split. Its items are placed from its own top. */
export type Row = { height: number; items: Placed[] };
/** Rows that go on the same page, when a page can hold them all. */
export type Block = Row[];

type Cell = { text: string; style: Style };
export type Column = { x: number; width: number; alignRight?: boolean; cells: Cell[] };

export type Pen = { widthOf: WidthOf; money: (cents: number) => string; right: number; width: number };

export const penFor = (widthOf: WidthOf, paper: Paper, currency: string): Pen => ({
  widthOf,
  money: (cents) => moneyOnPaper(cents, currency),
  right: paper.width - MARGIN,
  width: paper.width - MARGIN * 2,
});

export function layOut(sheet: InvoiceSheet, { widthOf, paper }: { widthOf: WidthOf; paper: Paper }): Page[] {
  const pen = penFor(widthOf, paper, sheet.currency);
  const blocks = [
    ...canceledMark(pen, sheet),
    head(pen, sheet),
    ...work(pen, sheet.groups),
    totals(pen, sheet),
    note(pen, sheet.note),
    howToPay(pen, sheet),
  ];
  return flow(blocks, { pen, paper, name: nameOf(sheet) });
}

/** What a paper is called: "Invoice INV-0042", or "Credit INV-0043". */
export const nameOf = ({ creditFor, printedNumber }: InvoiceSheet) =>
  `${creditFor ? "Credit" : "Invoice"} ${printedNumber}`;

/** The invoice font has no shekel or peso sign, so those two are printed by their codes. */
const moneyOnPaper = (cents: number, currency: string) =>
  formatMoney(cents, currency).replace("₪", "ILS\u00a0").replace("₱", "PHP\u00a0");

function wrap(pen: Pen, text: string, width: number, { size, bold }: Style): string[] {
  const clean = text
    .normalize("NFC")
    .replace(/\p{Cf}/gu, "")
    .replace(/[^\S\n\u00a0]/g, " ")
    .trim();
  if (!clean) return [];
  const fits = (line: string) => pen.widthOf(line, size, bold) <= width;
  return clean.split("\n").flatMap((paragraph) => wrapParagraph(paragraph, fits));
}

function wrapParagraph(paragraph: string, fits: (line: string) => boolean): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of paragraph.split(" ").filter(Boolean)) {
    const longer = line ? `${line} ${word}` : word;
    if (fits(longer)) {
      line = longer;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const letter of word) {
      if (line && !fits(line + letter)) {
        lines.push(line);
        line = "";
      }
      line += letter;
    }
  }
  return [...lines, line];
}

export const column = (pen: Pen, x: number, width: number, text: string, style: Style): Column => ({
  x,
  width,
  cells: wrap(pen, text, width, style).map((line) => ({ text: line, style })),
});

export const onTheRight = (col: Column): Column => ({ ...col, alignRight: true });

/** An amount ends at the right edge of the page, and is never broken in two. A range comes as words. */
export const amountAt = (pen: Pen, width: number, amount: number | string, style: Style): Column => ({
  x: pen.right - width,
  width,
  alignRight: true,
  cells: [{ text: typeof amount === "string" ? amount : pen.money(amount), style }],
});

export const stacked = (first: Column, ...rest: Column[]): Column => ({
  ...first,
  cells: [first, ...rest].flatMap((col) => col.cells),
});

/** Columns side by side, as rows that share a baseline. */
export function across(pen: Pen, columns: Column[]): Row[] {
  const count = Math.max(0, ...columns.map((col) => col.cells.length));
  return Array.from({ length: count }, (_, i) => {
    const size = Math.max(...columns.map((col) => col.cells[i]?.style.size ?? 0));
    const items = columns.flatMap((col): Placed[] => {
      const cell = col.cells[i];
      if (!cell?.text) return [];
      const { text, style } = cell;
      const x = col.alignRight ? col.x + col.width - pen.widthOf(text, style.size, style.bold) : col.x;
      return [{ kind: "text", x, y: size * 1.05, text, ...style }];
    });
    return { height: size * 1.4, items };
  });
}

export const space = (height: number): Row => ({ height, items: [] });

export const rule = (x: number, width: number): Row => ({
  height: 10,
  items: [{ kind: "rule", x, y: 4, width, thickness: 1.5 }],
});

const canceledMark = (pen: Pen, { state }: InvoiceSheet): Block[] =>
  state === "canceled" ? [[...across(pen, [column(pen, MARGIN, pen.width, "Canceled", BIG)]), space(12)]] : [];

function head(pen: Pen, sheet: InvoiceSheet): Block {
  const gap = 20;
  const unit = (pen.width - gap * 2) / 3.4;
  const party = (x: number, name: string, address: string) =>
    stacked(column(pen, x, unit * 1.2, name, HEADING), column(pen, x, unit * 1.2, address, QUIET));
  const labelX = pen.right - unit;
  const { creditFor, printedNumber } = sheet;
  const labels = column(pen, labelX, 44, creditFor ? "Credit\nDated\nInvoice" : "Invoice\nDated\nDue", QUIET);
  const values = [
    printedNumber,
    formatDate(sheet.issueDate, "full"),
    creditFor?.printedNumber ?? formatDate(sheet.dueDate, "full"),
  ];
  const facts = column(pen, labelX + 44, unit - 44, values.join("\n"), STRONG);
  const rows = across(pen, [
    party(MARGIN, sheet.from.name, sheet.from.address),
    party(MARGIN + unit * 1.2 + gap, `For ${sheet.to.name}`, sheet.to.address),
    labels,
    onTheRight(facts),
  ]);
  return [...rows, space(16)];
}

/** A line, with its own words for its hours and its amount when it is a range. */
export type PaperLine = SheetLine & { detail?: string; amount?: string };
type PaperGroup = Omit<SheetGroup, "lines"> & { lines: PaperLine[] };

/** Each project's lines. A heading goes with its first line, and a line is kept in one piece. */
export function work(pen: Pen, groups: PaperGroup[]): Block[] {
  const columns = lineColumns(pen, groups);
  return groups.flatMap((group) => {
    const [first = [], ...rest] = group.lines.map((line) => lineRows(pen, columns, line));
    return [[rule(MARGIN, pen.width), ...headingRows(pen, columns, group), ...first], ...rest];
  });
}

type LineColumns = { date: number; wordsX: number; words: number; detail: number; amount: number };

const detailOf = (pen: Pen, { detail, minutes, rateCents }: PaperLine) =>
  detail ?? (minutes === null || rateCents === null ? "" : `${formatMinutes(minutes)} at ${pen.money(rateCents)}`);

const dateOf = ({ workDate }: SheetLine) => (workDate ? formatDate(workDate) : "");

/** Each column is as wide as its widest entry, and the words get what is left. */
function lineColumns(pen: Pen, groups: PaperGroup[]): LineColumns {
  const lines = groups.flatMap((group) => group.lines);
  const widest = (texts: string[], { size, bold }: Style) =>
    texts.reduce((most, text) => Math.max(most, pen.widthOf(text, size, bold)), 0);
  const date = widest(lines.map(dateOf), QUIET);
  const detail = widest(
    lines.map((line) => detailOf(pen, line)),
    QUIET,
  );
  const amount = Math.max(
    widest(
      lines.map((line) => line.amount ?? pen.money(line.amountCents)),
      BODY,
    ),
    widest(
      groups.map((group) => pen.money(group.amountCents)),
      STRONG,
    ),
  );
  const wordsX = MARGIN + (date && date + GAP);
  return { date, wordsX, detail, amount, words: pen.right - wordsX - detail - amount - GAP * 2 };
}

function headingRows(pen: Pen, { amount }: LineColumns, { heading, amountCents }: PaperGroup): Row[] {
  if (!heading) return [];
  const rows = across(pen, [
    column(pen, MARGIN, pen.width - amount - GAP, heading, STRONG),
    amountAt(pen, amount, amountCents, STRONG),
  ]);
  return [...rows, space(4)];
}

function lineRows(pen: Pen, { date, wordsX, words, detail, amount }: LineColumns, line: PaperLine): Row[] {
  const rows = across(pen, [
    column(pen, MARGIN, date, dateOf(line), QUIET),
    column(pen, wordsX, words, line.description, BODY),
    onTheRight(column(pen, wordsX + words + GAP, detail, detailOf(pen, line), QUIET)),
    amountAt(pen, amount, line.amount ?? line.amountCents, BODY),
  ]);
  return [...rows, space(5)];
}

function totals(pen: Pen, sheet: InvoiceSheet): Block {
  const width = 260;
  const x = pen.right - width;
  const sum = (label: string, cents: number, style = STRONG, labelStyle = style) =>
    across(pen, [column(pen, x, 90, label, labelStyle), amountAt(pen, width - 90, cents, style)]);
  const { discountCents, taxBasisPoints, taxCents, credits, payments, balanceCents } = sheet;
  return [
    space(4),
    rule(x, width),
    ...(discountCents || taxBasisPoints ? sum("Subtotal", sheet.subtotalCents) : []),
    ...(discountCents ? sum("Discount", -discountCents) : []),
    ...(taxBasisPoints ? sum(`Tax ${taxBasisPoints / 100}%`, taxCents) : []),
    ...sum(sheet.creditFor ? "Total credit" : "Total", sheet.totalCents, BIG, STRONG),
    ...credits.flatMap((credit) => sum(`Credit ${credit.printedNumber}`, -credit.totalCents, BODY)),
    ...payments.flatMap((payment) => [
      ...sum(
        `${payment.amountCents < 0 ? "Given back" : "Paid"} ${formatDate(payment.receivedOn, "full")}`,
        -payment.amountCents,
        BODY,
      ),
      ...across(pen, [column(pen, x, width, howItCame(payment), SMALL)]),
    ]),
    ...(credits.length + payments.length
      ? sum(balanceCents < 0 ? "Paid too much" : "Balance due", Math.abs(balanceCents))
      : []),
  ];
}

export const note = (pen: Pen, text: string): Block => {
  const rows = across(pen, [column(pen, MARGIN, pen.width, text, QUIET)]);
  return rows.length ? [space(14), ...rows] : [];
};

function howToPay(pen: Pen, sheet: InvoiceSheet): Block {
  const { payTo, payNote, printedNumber } = sheet;
  if (!asksForMoney(sheet.state) || (!payTo.length && !payNote.trim())) return [];
  const full = (text: string, style: Style) => across(pen, [column(pen, MARGIN, pen.width, text, style)]);
  const owed = sheet.balanceCents > 0;
  const by = formatDate(sheet.dueDate, "long").replace(/^\w+, /, "");
  const ask = `By bank transfer, by ${by}. Please put the reference on it.`;
  const reference: [string, string] = ["Reference", `Invoice ${printedNumber}`];
  const details = payTo.length ? [...payTo.slice(0, 2), reference, ...payTo.slice(2)] : [];
  return [
    space(18),
    rule(MARGIN, pen.width),
    space(6),
    ...full("How to pay", HEADING),
    ...(payTo.length && owed ? full(ask, QUIET) : []),
    ...inThrees(pen, details),
    ...(payNote.trim() ? [space(8), ...full(payNote, QUIET)] : []),
  ];
}

function inThrees(pen: Pen, details: [string, string][]): Row[] {
  const gap = 14;
  const width = (pen.width - gap * 2) / 3;
  const rows: Row[] = [];
  for (let start = 0; start < details.length; start += 3) {
    const columns = details.slice(start, start + 3).map(([name, value], i) => {
      const x = MARGIN + i * (width + gap);
      return stacked(column(pen, x, width, name, SMALL), column(pen, x, width, value, STRONG));
    });
    rows.push(space(10), ...across(pen, columns));
  }
  return rows;
}

type Flow = {
  pen: Pen;
  paper: Paper;
  /** Said at the foot of each page. */ name: string;
  /** Repeated on every page after the first. */ top?: Block;
};

/** Fills pages in order, and numbers them when there are more than one. A block that no page can hold is split between its rows. */
export function flow(blocks: Block[], { pen, paper, name, top = [] }: Flow): Page[] {
  const bottom = paper.height - MARGIN - FOOTER;
  let page: Page = [];
  const pages = [page];
  let y = MARGIN;
  let start = y;
  const place = (row: Row) => {
    page.push(...row.items.map((item) => ({ ...item, y: y + item.y })));
    y += row.height;
  };
  const turnIfOver = (height: number) => {
    if (y === start || y + height <= bottom) return;
    page = [];
    pages.push(page);
    y = MARGIN;
    top.forEach(place);
    start = y;
  };
  for (const block of blocks) {
    turnIfOver(block.reduce((sum, row) => sum + row.height, 0));
    for (const row of block) {
      turnIfOver(row.height);
      place(row);
    }
  }
  return pages.length > 1 ? numbered(pen, pages, name, paper) : pages;
}

function numbered(pen: Pen, pages: Page[], name: string, paper: Paper): Page[] {
  return pages.map((page, i) => {
    const text = `${name}, page ${i + 1} of ${pages.length}`;
    const x = pen.right - pen.widthOf(text, SMALL.size, SMALL.bold);
    return [...page, { kind: "text", x, y: paper.height - MARGIN - SMALL.size * 0.25, text, ...SMALL }];
  });
}
