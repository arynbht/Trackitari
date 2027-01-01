import type { EstimateSheet } from "@/data/estimate-sheet";
import type { InvoiceSheet } from "@/data/invoice-sheet";
import { report, type Result } from "@/data/refusal";
import { app } from "@/ui/app";

/** An invoice, a credit or an estimate, drawn and ready to be saved. `name` has its number, such as "Invoice 1042". */
type Drawn = { name: string; clientName: string; bytes: Uint8Array };
export type Draw<Sheet> = (sheet: Sheet) => Promise<Drawn>;

/* Loaded only when a PDF is asked for, so the app doesn't start slower. */

/** What draws an invoice or a credit. */
export async function loadDrawing(): Promise<Draw<InvoiceSheet>> {
  const [{ invoicePdf }, { nameOf }, fonts] = await Promise.all([
    import("@/work/invoice-pdf"),
    import("@/work/invoice-layout"),
    paperFonts(),
  ]);
  return async (sheet) => ({
    name: nameOf(sheet),
    clientName: sheet.to.name,
    bytes: await invoicePdf(sheet, fonts),
  });
}

export async function loadEstimateDrawing(): Promise<Draw<EstimateSheet>> {
  const [{ estimatePdf }, fonts] = await Promise.all([import("@/work/estimate-pdf"), paperFonts()]);
  return async (sheet) => ({
    name: `Estimate ${sheet.number}`,
    clientName: sheet.to.name,
    bytes: await estimatePdf(sheet, fonts),
  });
}

/** The two fonts every paper is drawn with. */
export async function paperFonts() {
  const [regular, bold] = await Promise.all([
    fontBytes(import("@/ui/fonts/SchibstedGrotesk-Regular.ttf?url")),
    fontBytes(import("@/ui/fonts/SchibstedGrotesk-Bold.ttf?url")),
  ]);
  return { regular, bold };
}

async function fontBytes(font: Promise<{ default: string }>): Promise<Uint8Array> {
  const answer = await fetch((await font).default);
  if (!answer.ok) throw new Error(`The font for the PDF didn't load: ${answer.status}`);
  return new Uint8Array(await answer.arrayBuffer());
}

/** A whole client name can be longer than a file name may be. */
const fileName = ({ name, clientName }: Drawn) => `${name} ${[...clientName].slice(0, 60).join("")}.pdf`;

/**
 * Draws a paper, giving it its number if it needs one, and saves the PDF. What draws it is loaded first,
 * because nothing else can be saved while it gets its number. Says where the file went.
 */
export async function savePaper<Sheet>(
  load: () => Promise<Draw<Sheet>>,
  numberAndDraw: (draw: Draw<Sheet>) => Promise<Result<Drawn>>,
): Promise<Result<string>> {
  let draw: Draw<Sheet>;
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
    return { ok: false, error: `${name} has its number, but the PDF didn't save. Press Save the PDF to try again.` };
  }
}

/** Opens an email in the person's own mail app. `then` is what else they have to do if it doesn't open. */
export async function openEmail(link: string, who: string, then = ""): Promise<Result<void>> {
  try {
    await app().openLink(link);
    return { ok: true, data: undefined };
  } catch (error) {
    report(error);
    return { ok: false, error: `Your email didn't open. Write to ${who} yourself${then}.` };
  }
}
