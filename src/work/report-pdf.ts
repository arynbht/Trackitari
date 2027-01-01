import type { Sheet } from "@/domain/sheet";
import { paperFor } from "./invoice-layout";
import { paperPdf, type FontFiles } from "./invoice-pdf";
import { layOutReport, turned, type From } from "./report-layout";

/** A report as a file to print or send along, on the same paper as the invoices. */
export function reportPdf(sheet: Sheet, from: From, files: FontFiles): Promise<Uint8Array> {
  const paper = turned(sheet, paperFor(sheet.currency));
  const place = (widthOf: Parameters<typeof layOutReport>[2]["widthOf"]) =>
    layOutReport(sheet, from, { widthOf, paper });
  return paperPdf({ what: "report", title: sheet.title, paper, place }, files);
}
