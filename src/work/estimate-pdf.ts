import type { EstimateSheet } from "@/data/estimate-sheet";
import { layOutEstimate } from "./estimate-layout";
import { paperPdf, type FontFiles } from "./invoice-pdf";

export const estimatePdf = (sheet: EstimateSheet, files: FontFiles): Promise<Uint8Array> =>
  paperPdf({ kind: "estimate", title: `Estimate ${sheet.number}`, currency: sheet.currency }, files, (tools) =>
    layOutEstimate(sheet, tools),
  );
