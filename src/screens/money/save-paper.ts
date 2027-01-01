import type { EstimateSheet } from "@/data/estimate-sheet";
import type { InvoiceSheet } from "@/data/invoice-sheet";
import { report, type Result } from "@/data/refusal";
import { app } from "@/ui/app";

/* Loaded only when a PDF is asked for, so the app doesn't start slower. */

export type DrawInvoice = (sheet: InvoiceSheet) => Promise<Uint8Array>;
export type DrawEstimate = (sheet: EstimateSheet) => Promise<Uint8Array>;

export async function loadInvoiceDrawing(): Promise<DrawInvoice> {
  const [{ invoicePdf }, fonts] = await Promise.all([import("@/work/invoice-pdf"), loadFonts()]);
  return (sheet) => invoicePdf(sheet, fonts);
}

export async function loadEstimateDrawing(): Promise<DrawEstimate> {
  const [{ estimatePdf }, fonts] = await Promise.all([import("@/work/estimate-pdf"), loadFonts()]);
  return (sheet) => estimatePdf(sheet, fonts);
}

async function loadFonts() {
  const [regular, bold] = await Promise.all([
    fontBytes(import("@/ui/fonts/SchibstedGrotesk-Regular.ttf?url")),
    fontBytes(import("@/ui/fonts/SchibstedGrotesk-Bold.ttf?url")),
  ]);
  return { regular, bold };
}

async function fontBytes(font: Promise<{ default: string }>): Promise<Uint8Array> {
  const answer = await fetch((await font).default);
  if (!answer.ok) throw new Error(`The font didn't load: ${answer.status}`);
  return new Uint8Array(await answer.arrayBuffer());
}

/** `name` is what it is and its number, such as "Invoice 1042". */
type Drawn = { name: string; clientName: string; bytes: Uint8Array };

/** A whole client name can be longer than a file name may be. */
const fileName = ({ name, clientName }: Drawn) => `${name} ${[...clientName].slice(0, 60).join("")}.pdf`;

/**
 * Gives a paper its number and saves the PDF. What draws it is loaded first, because nothing else can
 * be saved while it gets its number. Says where the file went.
 */
export async function savePaper<Draw>(
  load: () => Promise<Draw>,
  numberAndDraw: (draw: Draw) => Promise<Result<Drawn>>,
): Promise<Result<string>> {
  let draw: Draw;
  try {
    draw = await load();
  } catch (error) {
    report(error);
    return { ok: false, error: "The PDF wasn't made, and nothing was changed. Try again." };
  }
  const drawn = await numberAndDraw(draw);
  if (!drawn.ok) return drawn;
  try {
    return { ok: true, data: await app().saveFile(fileName(drawn.data), drawn.data.bytes) };
  } catch (error) {
    report(error);
    const { name } = drawn.data;
    return {
      ok: false,
      error: `${name} has its number, but the PDF didn't save. Press Save the PDF to try again.`,
    };
  }
}
