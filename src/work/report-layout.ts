/** Where a report's figures go on paper. */
import { isFigure, sayCell, type Cell, type Section, type Sheet } from "@/domain/sheet";
import {
  across,
  BIG,
  BODY,
  column,
  flow,
  HEADING,
  MARGIN,
  onTheRight,
  penFor,
  QUIET,
  rule,
  space,
  STRONG,
  type Block,
  type Page,
  type Paper,
  type Pen,
  type Style,
  type WidthOf,
} from "./invoice-layout";

/** Whose report it is, as their invoices say it. */
export type From = { name: string; address: string };

const GAP = 14;
/** More columns than this stand on a page turned on its side. */
const UPRIGHT = 6;
const NARROWEST = 40;

export const turned = (sheet: Sheet, { width, height }: Paper): Paper =>
  sheet.columns.length > UPRIGHT ? { width: height, height: width } : { width, height };

export function layOutReport(sheet: Sheet, from: From, { widthOf, paper }: { widthOf: WidthOf; paper: Paper }): Page[] {
  const pen = penFor(widthOf, paper, sheet.currency);
  const table = { pen, sheet, places: placesOf(pen, sheet) };
  const names = [
    ...line(
      table,
      sheet.columns.map(({ name }) => name),
      QUIET,
    ),
    space(3),
  ];
  const blocks = [
    sender(pen, from),
    [...across(pen, [column(pen, MARGIN, pen.width, sheet.title, BIG)]), space(14)],
    names,
    ...sheet.sections.flatMap((section) => sectionBlocks(table, section)),
    ...(sheet.total ? [[space(8), rule(MARGIN, pen.width), ...line(table, sheet.total, STRONG)]] : []),
    sheet.about.length
      ? [space(18), ...across(pen, [column(pen, MARGIN, Math.min(pen.width, 440), sheet.about.join(" "), QUIET)])]
      : [],
  ];
  return flow(blocks, { pen, paper, name: from.name || sheet.title, top: names });
}

const sender = (pen: Pen, { name, address }: From): Block => [
  ...across(pen, [column(pen, MARGIN, pen.width, name, HEADING)]),
  ...across(pen, [column(pen, MARGIN, pen.width, address, QUIET)]),
  space(20),
];

type Place = { x: number; width: number };
type Table = { pen: Pen; sheet: Sheet; places: Place[] };

/** Money is said as the invoice says it, so a sign the font lacks is printed by its code. */
const say = ({ pen, sheet }: Pick<Table, "pen" | "sheet">, cell: Cell | undefined, at: number): string => {
  const kind = sheet.columns[at]?.kind ?? "text";
  return kind === "money" && typeof cell === "number" ? pen.money(cell) : sayCell(cell, kind, sheet);
};

/** A figure's column is as wide as its widest figure, and the words share what is left. */
function placesOf(pen: Pen, sheet: Sheet): Place[] {
  const lines = sheet.sections.flatMap(({ rows, total }) => [
    ...rows.map((row) => row.cells),
    ...(total ? [total] : []),
  ]);
  const widest = (at: number, name: string) =>
    Math.max(
      NARROWEST,
      ...name.split(" ").map((word) => pen.widthOf(word, QUIET.size, QUIET.bold)),
      ...[...lines, sheet.total ?? []].map((cells) =>
        pen.widthOf(say({ pen, sheet }, cells[at], at), STRONG.size, STRONG.bold),
      ),
    );
  const fixed = sheet.columns.map(({ kind, name }, at) => (kind === "text" ? null : widest(at, name)));
  const taken = fixed.reduce<number>((sum, width) => sum + (width ?? 0), 0) + GAP * (fixed.length - 1);
  const words = (pen.width - taken) / Math.max(1, fixed.filter((width) => width === null).length);
  let x = MARGIN;
  return fixed.map((width) => {
    const place = { x, width: width ?? words };
    x += place.width + GAP;
    return place;
  });
}

function line(table: Table, cells: Cell[], style: Style): Block {
  const { pen, sheet, places } = table;
  const columns = places.map(({ x, width }, at) => {
    const words = column(pen, x, width, say(table, cells[at], at), style);
    return isFigure(sheet.columns[at]?.kind ?? "text") ? onTheRight(words) : words;
  });
  return across(pen, columns);
}

/** A heading goes with its first row, and the total with the last one. */
function sectionBlocks(table: Table, { group, detail, rows, total }: Section): Block[] {
  const { pen } = table;
  const name = [group.filter(Boolean).join(", "), detail].filter(Boolean).join(". ");
  const heading = name ? [space(12), ...across(pen, [column(pen, MARGIN, pen.width, name, STRONG)]), space(3)] : [];
  const blocks = rows.map((row): Block => [...line(table, row.cells, BODY), space(4)]);
  const [first = [], ...rest] = blocks;
  const all = [[...heading, ...first], ...rest];
  const sum = total && rows.length > 1 ? line(table, total, STRONG) : [];
  return [...all.slice(0, -1), [...(all.at(-1) ?? []), ...sum]];
}
