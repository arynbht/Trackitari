/** The invoice as a file: the layout drawn with the app's own fonts inside it. */
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { InvoiceSheet } from "@/data/invoice-sheet";
import { Refusal } from "@/data/refusal";
import { layOut, paperFor, type Page, type Paper, type WidthOf } from "./invoice-layout";

export type FontFiles = { regular: Uint8Array; bold: Uint8Array };

type Fonts = { regular: PDFFont; bold: PDFFont };

/** The paper's --ink and --sub, by day. An invoice stays white at night. */
const TONES = { ink: rgb(10 / 255, 35 / 255, 41 / 255), sub: rgb(70 / 255, 94 / 255, 101 / 255) };

export const invoicePdf = (sheet: InvoiceSheet, files: FontFiles): Promise<Uint8Array> =>
  paperPdf({ kind: "invoice", title: `Invoice ${sheet.number}`, currency: sheet.currency }, files, (tools) =>
    layOut(sheet, tools),
  );

type About = { kind: "invoice" | "estimate"; title: string; currency: string };

/** Draws what was laid out on the paper people with this currency use. */
export async function paperPdf(
  { kind, title, currency }: About,
  files: FontFiles,
  lay: (tools: { widthOf: WidthOf; paper: Paper }) => Page[],
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  const fonts = await embed(pdf, files);
  const widthOf: WidthOf = (text, size, bold) => fontFor(fonts, bold).widthOfTextAtSize(text, size);
  const paper = paperFor(currency);
  const pages = lay({ widthOf, paper });
  refuseUnknownLetters(kind, pages, fonts);
  for (const page of pages) draw(pdf.addPage([paper.width, paper.height]), page, paper, fonts);
  return pdf.save();
}

async function embed(pdf: PDFDocument, { regular, bold }: FontFiles): Promise<Fonts> {
  pdf.registerFontkit(fontkit);
  const options = { subset: true, features: { liga: false, clig: false, calt: false } };
  return { regular: await pdf.embedFont(regular, options), bold: await pdf.embedFont(bold, options) };
}

const fontFor = (fonts: Fonts, bold: boolean) => (bold ? fonts.bold : fonts.regular);

/** A font draws an empty box for a letter it lacks, so such a letter stops the file. */
function refuseUnknownLetters(kind: About["kind"], pages: Page[], fonts: Fonts): void {
  const known = { regular: new Set(fonts.regular.getCharacterSet()), bold: new Set(fonts.bold.getCharacterSet()) };
  for (const placed of pages.flat()) {
    if (placed.kind !== "text") continue;
    const letters = placed.bold ? known.bold : known.regular;
    const unknown = [...placed.text].find((letter) => !letters.has(letter.codePointAt(0)!));
    if (unknown) throw new Refusal(`The ${kind}'s font can't draw “${unknown}”. Take it out and try again.`);
  }
}

/** PDF measures up from the bottom of the page, and the layout down from the top. */
function draw(target: PDFPage, page: Page, paper: Paper, fonts: Fonts): void {
  for (const placed of page) {
    const y = paper.height - placed.y;
    if (placed.kind === "text") {
      const { x, text, size, bold, tone } = placed;
      target.drawText(text, { x, y, size, font: fontFor(fonts, bold), color: TONES[tone] });
    } else {
      const { x, width, thickness } = placed;
      target.drawRectangle({ x, y: y - thickness, width, height: thickness, color: TONES.ink });
    }
  }
}
