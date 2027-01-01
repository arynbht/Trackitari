import { z } from "zod";
import { cancelCredit, creditInvoice, creditSheetOf, noteCreditEmailed, type CreditSheet } from "@/data/credits";
import type { Tx } from "@/data/db";
import type { InvoiceSheet } from "@/data/invoice-sheet";
import type { Me } from "@/data/me";
import { clientOf } from "@/data/projects";
import { Refusal, type Result } from "@/data/refusal";
import { creditEmail } from "@/domain/invoice-email";
import { parseMoney } from "@/domain/money";
import { localDate } from "@/domain/time";
import { action } from "@/ui/app";
import { loadDrawing, openEmail, savePaper, type Draw } from "./pdf-file";

/** The credit page: the sheet, where its email goes, and the day that was last written. */
export const loadCreditPage = (id: string) => async (tx: Tx, me: Me) => {
  const sheet = await creditSheetOf(tx, id);
  const client = sheet ? await clientOf(tx, sheet.clientId) : null;
  const writtenOn = sheet?.emailedAt ? localDate(sheet.emailedAt, me.timezone) : null;
  return { sheet, email: client?.email ?? "", writtenOn };
};

const credit = z.object({
  invoiceId: z.string(),
  /** As it was typed, before tax. Null for everything that is left. */
  netCents: z
    .string()
    .transform((typed, context) => {
      const cents = parseMoney(typed);
      if (cents) return cents;
      context.addIssue({ code: "custom", message: "Enter the amount to take off, such as 250 or 99.50." });
      return z.NEVER;
    })
    .nullable(),
  reason: z.string().trim().min(1, "Say what the credit is for.").max(2000, "That is too long."),
});

/** With the new credit's id. */
export const makeCredit = action(credit, (tx, me, { invoiceId, ...input }, now) =>
  creditInvoice(tx, me, invoiceId, input, now),
);

export const takeBackCredit = action(z.string(), (tx, _me, id, now) => cancelCredit(tx, id, now));

const drawCredit = (draw: Draw<InvoiceSheet>) =>
  action(z.string(), async (tx, _me, id) => {
    const sheet = await creditSheetOf(tx, id);
    if (!sheet) throw new Refusal("That credit isn't there.");
    return draw(sheet);
  });

export const saveCreditPdf = (id: string): Promise<Result<string>> =>
  savePaper(loadDrawing, (draw) => drawCredit(draw)(id));

const noteWritten = action(z.string(), (tx, _me, id, now) => noteCreditEmailed(tx, id, now));

export async function writeCreditEmail({ sheet, email }: { sheet: CreditSheet; email: string }): Promise<Result<void>> {
  const opened = await openEmail(creditEmail(sheet, email), email || sheet.to.name, " and add the PDF");
  return opened.ok ? noteWritten(sheet.id) : opened;
}
