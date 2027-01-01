import { z } from "zod";
import { giveBack, removeGivenBack } from "@/data/credits";
import type { Tx } from "@/data/db";
import { depositLeftOn, depositsTakenOff, type DepositLeft } from "@/data/deposits";
import { taxNotOn, type Estimated } from "@/data/draft-tax";
import { addPayment, cancelInvoice, issueInvoice, noteEmailed, removePayment } from "@/data/invoices";
import { sheetOf, type InvoiceSheet } from "@/data/invoice-sheet";
import type { Me } from "@/data/me";
import { clientOf } from "@/data/projects";
import { invoicesToRemind } from "@/data/reminders";
import type { Result } from "@/data/refusal";
import { invoiceEmail } from "@/domain/invoice-email";
import { parseMoney } from "@/domain/money";
import { PAID_BY } from "@/domain/paid-by";
import { localDate } from "@/domain/time";
import { action } from "@/ui/app";
import { loadInvoice } from "./draft-actions";
import { loadDrawing, openEmail, savePaper, type Draw } from "./pdf-file";

/** The invoice page: the sheet, where its email goes, and the day that was last written. */
export const loadInvoicePage = (id: string) => async (tx: Tx, me: Me, now: Date) => {
  const page = await loadInvoice(id)(tx, me, now);
  const client = page.sheet ? await clientOf(tx, page.sheet.clientId) : null;
  const emailedAt = page.sheet?.emailedAt;
  const writtenOn = emailedAt ? localDate(emailedAt, me.timezone) : null;
  const [remind = null] = await invoicesToRemind(tx, me, now, id);
  return { ...page, email: client?.email ?? "", writtenOn, remind, beside: await besideOf(tx, id, page.sheet) };
};

export type Beside = {
  /** A deposit that has to come off this draft by hand, if it is to come off here. */
  depositLeft: DepositLeft | null;
  /** An estimate this draft bills with another tax than was agreed. */
  otherTax: Estimated | null;
  /** Whether a draft takes off a deposit this invoice bills. */
  offDraft: boolean;
};

/** What was agreed or billed elsewhere and matters here. */
async function besideOf(tx: Tx, id: string, sheet: InvoiceSheet | null): Promise<Beside> {
  if (sheet?.state === "draft") {
    return { depositLeft: await depositLeftOn(tx, id), otherTax: await taxNotOn(tx, id), offDraft: false };
  }
  const offDraft = (await depositsTakenOff(tx, id)).some(({ by }) => by === null);
  return { depositLeft: null, otherTax: null, offDraft };
}

/** The number and the drawing are one change, so a file that can't be drawn leaves no number used. */
const numberAndDraw = (draw: Draw<InvoiceSheet>) =>
  action(z.string(), async (tx, me, id, now) => {
    await issueInvoice(tx, me, id, now);
    return draw((await sheetOf(tx, me, id, now))!);
  });

/** Says where the file went. */
export const savePdf = (id: string): Promise<Result<string>> =>
  savePaper(loadDrawing, (draw) => numberAndDraw(draw)(id));

const noteWritten = action(z.string(), (tx, _me, id, now) => noteEmailed(tx, id, now));

/** Opens the email in the person's own mail app, then remembers when. */
export async function writeEmail({ sheet, email }: { sheet: InvoiceSheet; email: string }): Promise<Result<void>> {
  const opened = await openEmail(invoiceEmail(sheet, email), email || sheet.to.name, " and add the PDF");
  return opened.ok ? noteWritten(sheet.id) : opened;
}

/** Money that moved outside the app, as the person writes it down. */
const moved = (ask: string) =>
  z.object({
    id: z.string(),
    on: z.iso.date("Choose the day."),
    amountCents: z.string().transform((typed, context) => {
      const cents = parseMoney(typed);
      if (cents) return cents;
      context.addIssue({ code: "custom", message: ask });
      return z.NEVER;
    }),
    method: z.enum(PAID_BY),
    note: z.string().trim().max(500, "That note is too long."),
  });

export const savePayment = action(
  moved("Enter the amount that arrived, such as 250 or 99.50."),
  (tx, me, { id, on, ...payment }, now) => addPayment(tx, me, id, { ...payment, receivedOn: on }, now),
);

export const saveGivenBack = action(
  moved("Enter the amount you gave back, such as 250 or 99.50."),
  (tx, me, { id, on, ...given }, now) => giveBack(tx, me, id, { ...given, givenOn: on }, now),
);

export const takeOffPayment = action(z.object({ invoiceId: z.string(), paymentId: z.string() }), (tx, _me, payment) =>
  removePayment(tx, payment.invoiceId, payment.paymentId),
);

export const takeOffGivenBack = action(z.object({ invoiceId: z.string(), paymentId: z.string() }), (tx, _me, given) =>
  removeGivenBack(tx, given.invoiceId, given.paymentId),
);

export const cancel = action(z.string(), (tx, _me, id, now) => cancelInvoice(tx, id, now));
