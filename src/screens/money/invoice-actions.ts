import { z } from "zod";
import type { Tx } from "@/data/db";
import { addPayment, cancelInvoice, issueInvoice, noteEmailed, removePayment } from "@/data/invoices";
import { sheetOf, type InvoiceSheet } from "@/data/invoice-sheet";
import type { Me } from "@/data/me";
import { clientOf } from "@/data/projects";
import type { Result } from "@/data/refusal";
import { invoiceEmail } from "@/domain/invoice-email";
import { parseMoney } from "@/domain/money";
import { localDate } from "@/domain/time";
import { action, app } from "@/ui/app";
import { loadInvoice } from "./draft-actions";
import { report } from "@/data/refusal";

/** The invoice page: the sheet, where its email goes, and the day that was last written. */
export const loadInvoicePage = (id: string) => async (tx: Tx, me: Me, now: Date) => {
  const page = await loadInvoice(id)(tx, me, now);
  const client = page.sheet ? await clientOf(tx, page.sheet.clientId) : null;
  const emailedAt = page.sheet?.emailedAt;
  const writtenOn = emailedAt ? localDate(emailedAt, me.timezone) : null;
  return { ...page, email: client?.email ?? "", writtenOn };
};

/** Loaded only when a PDF is asked for, so the app doesn't start slower. */
async function loadDrawing() {
  const [{ invoicePdf }, fonts] = await Promise.all([import("@/work/invoice-pdf"), paperFonts()]);
  return (sheet: InvoiceSheet) => invoicePdf(sheet, fonts);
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

/** The number and the drawing are one change, so a file that can't be drawn leaves no number used. */
const numberAndDraw = action(z.string(), async (tx, me, id, now) => {
  const draw = await loadDrawing();
  await issueInvoice(tx, me, id, now);
  const sheet = (await sheetOf(tx, me, id, now))!;
  return { number: sheet.number, clientName: sheet.to.name, bytes: await draw(sheet) };
});

/** A whole client name can be longer than a file name may be. */
const fileName = (number: number, clientName: string) =>
  `Invoice ${number} ${[...clientName].slice(0, 60).join("")}.pdf`;

/** Says where the file went. */
export async function savePdf(id: string): Promise<Result<string>> {
  const drawn = await numberAndDraw(id);
  if (!drawn.ok) return drawn;
  const { number, clientName, bytes } = drawn.data;
  try {
    return { ok: true, data: await app().saveFile(fileName(number, clientName), bytes) };
  } catch (error) {
    report(error);
    return {
      ok: false,
      error: `Invoice ${number} has its number, but the PDF didn't save. Press Save the PDF to try again.`,
    };
  }
}

const noteWritten = action(z.string(), (tx, _me, id, now) => noteEmailed(tx, id, now));

/** Opens the email in the person's own mail app, then remembers when. */
export async function writeEmail({ sheet, email }: { sheet: InvoiceSheet; email: string }): Promise<Result<void>> {
  try {
    await app().openLink(invoiceEmail(sheet, email));
  } catch (error) {
    report(error);
    const to = email || sheet.to.name;
    return { ok: false, error: `Your email didn't open. Write to ${to} yourself and add the PDF.` };
  }
  return noteWritten(sheet.id);
}

const arrived = z.object({
  id: z.string(),
  receivedOn: z.iso.date("Choose the day it arrived."),
  amountCents: z.string().transform((typed, context) => {
    const cents = parseMoney(typed);
    if (cents) return cents;
    context.addIssue({ code: "custom", message: "Enter the amount that arrived, such as 250 or 99.50." });
    return z.NEVER;
  }),
});

export const savePayment = action(arrived, (tx, me, { id, ...payment }, now) =>
  addPayment(tx, me, id, { ...payment, note: "" }, now),
);

export const takeOffPayment = action(z.object({ invoiceId: z.string(), paymentId: z.string() }), (tx, _me, payment) =>
  removePayment(tx, payment.invoiceId, payment.paymentId),
);

export const cancel = action(z.string(), (tx, _me, id, now) => cancelInvoice(tx, id, now));
