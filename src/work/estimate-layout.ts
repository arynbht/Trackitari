/** Where everything on an estimate goes on paper, with the same pieces as an invoice. */
import type { EstimateSheet } from "@/data/estimate-sheet";
import { formatDate } from "@/domain/time";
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
  type Pen,
  type WidthOf,
} from "./invoice-layout";

export function layOutEstimate(sheet: EstimateSheet, tools: { widthOf: WidthOf; paper: Paper }): Page[] {
  const pen = penFor(tools.widthOf, tools.paper, sheet.currency);
  const lines = sheet.lines.map((line) => ({ ...line, workDate: null }));
  const blocks = [
    head(pen, sheet),
    [...across(pen, [column(pen, MARGIN, pen.width, sheet.title, BIG)]), space(10)],
    ...work(pen, [{ heading: "", amountCents: sheet.totalCents, lines }]),
    total(pen, sheet),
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

function total(pen: Pen, { totalCents }: EstimateSheet): Block {
  const width = 260;
  const x = pen.right - width;
  return [
    space(4),
    rule(x, width),
    ...across(pen, [column(pen, x, 90, "Total", STRONG), amountAt(pen, width - 90, totalCents, BIG)]),
  ];
}

function holds(pen: Pen, { validUntil }: EstimateSheet): Block {
  if (!validUntil) return [];
  const said = `This estimate holds until ${formatDate(validUntil, "full")}.`;
  return [space(14), ...across(pen, [column(pen, MARGIN, pen.width, said, STRONG)])];
}
