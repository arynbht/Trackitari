/** Where everything on an estimate goes on paper, with the same pieces as an invoice. */
import type { EstimateLine, EstimateSheet } from "@/data/estimate-sheet";
import { aboutOptional } from "@/domain/estimate-paper";
import { formatDate, formatMinutes } from "@/domain/time";
import {
  across,
  amountAt,
  BIG,
  column,
  HEADING,
  flow,
  MARGIN,
  note,
  onTheRight,
  penFor,
  QUIET,
  rule,
  space,
  stacked,
  STRONG,
  work,
  type Block,
  type Page,
  type Paper,
  type PaperLine,
  type Pen,
  type WidthOf,
} from "./invoice-layout";

export function layOutEstimate(sheet: EstimateSheet, tools: { widthOf: WidthOf; paper: Paper }): Page[] {
  const pen = penFor(tools.widthOf, tools.paper, sheet.currency);
  const asked = sheet.lines.filter((line) => !line.optional);
  const blocks = [
    head(pen, sheet),
    [...across(pen, [column(pen, MARGIN, pen.width, sheet.title, BIG)]), space(10)],
    ...linesOn(pen, asked),
    totals(pen, sheet),
    ...optional(pen, sheet),
    note(pen, sheet.note),
    holds(pen, sheet),
  ];
  return flow(blocks, { pen, paper: tools.paper, name: `Estimate ${sheet.number}` });
}

function head(pen: Pen, sheet: EstimateSheet): Block {
  const gap = 20;
  const unit = (pen.width - gap * 2) / 3.4;
  const party = (x: number, name: string, address: string) =>
    stacked(column(pen, x, unit * 1.2, name, HEADING), column(pen, x, unit * 1.2, address, QUIET));
  const labelX = pen.right - unit;
  const values = [String(sheet.number), formatDate(sheet.issueDate, "full")];
  const rows = across(pen, [
    party(MARGIN, sheet.from.name, sheet.from.address),
    party(MARGIN + unit * 1.2 + gap, `For ${sheet.to.name}`, sheet.to.address),
    column(pen, labelX, 50, "Estimate\nDated", QUIET),
    onTheRight(column(pen, labelX + 50, unit - 50, values.join("\n"), STRONG)),
  ]);
  return [...rows, space(20)];
}

const ends = (pen: Pen, from: number, to: number) =>
  from === to ? pen.money(from) : `${pen.money(from)} to ${pen.money(to)}`;

/** A range says both ends, of its hours and of its amount. */
function paperLine(pen: Pen, line: EstimateLine): PaperLine {
  const { minutes, toMinutes, rateCents, amountCents, toAmountCents } = line;
  const plain = { ...line, workDate: null };
  if (toAmountCents === null) return plain;
  const amount = ends(pen, amountCents, toAmountCents);
  if (minutes === null || toMinutes === null) return { ...plain, amount };
  const hours = `${formatMinutes(minutes)} to ${formatMinutes(toMinutes)}`;
  return { ...plain, amount, detail: `${hours} at ${pen.money(rateCents ?? 0)}` };
}

const linesOn = (pen: Pen, lines: EstimateLine[]) =>
  work(pen, [{ heading: "", amountCents: 0, lines: lines.map((line) => paperLine(pen, line)) }]);

const LABEL = 90;

function totals(pen: Pen, sheet: EstimateSheet): Block {
  const total = ends(pen, sheet.totalCents, sheet.totalToCents);
  const width = Math.max(260, LABEL + 10 + pen.widthOf(total, BIG.size, BIG.bold));
  const x = pen.right - width;
  const sum = (label: string, said: string, style = STRONG) =>
    across(pen, [column(pen, x, LABEL, label, STRONG), amountAt(pen, width - LABEL, said, style)]);
  return [
    space(4),
    rule(x, width),
    ...(sheet.taxBasisPoints
      ? [
          ...sum("Subtotal", ends(pen, sheet.netCents, sheet.netToCents)),
          ...sum(`Tax ${sheet.taxBasisPoints / 100}%`, ends(pen, sheet.taxCents, sheet.taxToCents)),
        ]
      : []),
    ...sum("Total", total, BIG),
  ];
}

/** What the client may take or leave, apart from the total. Its heading goes with its first line. */
function optional(pen: Pen, sheet: EstimateSheet): Block[] {
  const lines = sheet.lines.filter((line) => line.optional);
  if (!lines.length) return [];
  const full = (text: string, style: typeof BIG) => across(pen, [column(pen, MARGIN, pen.width, text, style)]);
  const [first = [], ...rest] = linesOn(pen, lines);
  return [[space(18), ...full("Optional", HEADING), ...full(aboutOptional(sheet), QUIET), space(8), ...first], ...rest];
}

function holds(pen: Pen, { validUntil }: EstimateSheet): Block {
  if (!validUntil) return [];
  const said = `This estimate holds until ${formatDate(validUntil, "full")}.`;
  return [space(14), ...across(pen, [column(pen, MARGIN, pen.width, said, STRONG)])];
}
