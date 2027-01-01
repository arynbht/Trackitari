import type { EstimateSheet } from "@/data/estimate-sheet";
import { layOutEstimate } from "./estimate-layout";
import { paperFor, type WidthOf } from "./invoice-layout";
import { paperPdf, type FontFiles } from "./invoice-pdf";

export function estimatePdf(sheet: EstimateSheet, files: FontFiles): Promise<Uint8Array> {
  const paper = paperFor(sheet.currency);
  const place = (widthOf: WidthOf) => layOutEstimate(sheet, { widthOf, paper });
  return paperPdf({ what: "estimate", title: `Estimate ${sheet.number}`, paper, place }, files);
}
