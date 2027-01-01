import type { InvoiceSheet } from "@/data/invoice-sheet";
import { report, type Result } from "@/data/refusal";
import { app } from "@/ui/app";

/** An invoice or a credit, drawn and ready to be saved. */
type Drawn = { name: string; clientName: string; bytes: Uint8Array };

/** Loaded only when a PDF is asked for, so the app doesn't start slower. */
export async function loadDrawing() {
  const [{ invoicePdf }, { nameOf }, fonts] = await Promise.all([
    import("@/work/invoice-pdf"),
    import("@/work/invoice-layout"),
    paperFonts(),
  ]);
  return async (sheet: InvoiceSheet): Promise<Drawn> => ({
    name: nameOf(sheet),
    clientName: sheet.to.name,
    bytes: await invoicePdf(sheet, fonts),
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

/** Says where the file went. */
export async function saveDrawn(drawn: Drawn): Promise<Result<string>> {
  try {
    return { ok: true, data: await app().saveFile(fileName(drawn), drawn.bytes) };
  } catch (error) {
    report(error);
    return {
      ok: false,
      error: `${drawn.name} has its number, but the PDF didn't save. Press Save the PDF to try again.`,
    };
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
