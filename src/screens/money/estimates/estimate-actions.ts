import { z } from "zod";
import type { Tx } from "@/data/db";
import { estimateSheetOf, type EstimateSheet } from "@/data/estimate-sheet";
import { billDeposit, startProject, takeDepositOff } from "@/data/estimate-start";
import * as estimates from "@/data/estimates";
import type { Me } from "@/data/me";
import type { Result } from "@/data/refusal";
import { loadSettings } from "@/data/settings";
import { estimateEmail } from "@/domain/estimate-email";
import { parseMoney } from "@/domain/money";
import { localDate } from "@/domain/time";
import { action } from "@/ui/app";
import { typedAmount } from "../../clients/project-dialog";
import { loadEstimateDrawing, openEmail, savePaper, type Draw } from "../pdf-file";

export const loadEstimates = (tx: Tx, me: Me, now: Date) => estimates.listEstimates(tx, localDate(now, me.timezone));

/** One estimate and who it can be for. `sheet` is null for a new one, and for one that isn't there. */
export const loadEstimatePage = (id: string) => async (tx: Tx, me: Me, now: Date) => {
  const sheet = id === "new" ? null : await estimateSheetOf(tx, me, id, now);
  const { rateCents } = await loadSettings(tx);
  const clients = await estimates.clientsToEstimate(tx, sheet?.clientId ?? null);
  const dayOf = (at: Date | null | undefined) => (at ? localDate(at, me.timezone) : null);
  return {
    missing: id !== "new" && !sheet,
    sheet,
    currency: sheet?.currency ?? me.currency,
    today: localDate(now, me.timezone),
    usualRate: typedAmount(rateCents),
    clients: clients.map((client) => ({
      id: client.id,
      name: client.name,
      email: client.email,
      rate: typedAmount(client.rateCents ?? rateCents),
    })),
    writtenOn: dayOf(sheet?.emailedAt),
    answeredOn: dayOf(sheet?.answeredAt),
  };
};

export type EstimatePage = Awaited<ReturnType<ReturnType<typeof loadEstimatePage>>>;

const description = z.string().trim().min(1, "Say what each line is for.").max(2000, "That is too long.");
const cents = z.number().int().max(1_000_000_000, "That amount is too large.");

const optional = z.boolean().default(false);
const minutes = z.number().int().min(1).max(600_000);

const line = z.union(
  [
    z.object({ description, optional, minutes, toMinutes: minutes.nullable().default(null), rateCents: cents.min(0) }),
    z.object({ description, optional, amountCents: cents.min(1), toAmountCents: cents.nullable().default(null) }),
  ],
  "A line needs a description, and hours with a rate or an amount.",
);

const typed = z.object({
  id: z.string().nullable(),
  clientId: z.string().min(1, "Choose a client."),
  title: z.string().trim().min(1, "Give the estimate a title.").max(160, "That title is too long."),
  validUntil: z.iso.date("Choose a day, or leave it empty.").nullable(),
  note: z.string().trim().max(2000, "That note is too long."),
  taxBasisPoints: z.number().int().min(0).max(10_000).default(0),
  lines: z.array(line),
});

export const saveDraft = action(typed, (tx, me, input, now) => estimates.saveEstimate(tx, me, input, now));

/** The number and the drawing are one change, so a file that can't be drawn leaves no number used. */
const numberAndDraw = (draw: Draw<EstimateSheet>) =>
  action(z.string(), async (tx, me, id, now) => {
    await estimates.issueEstimate(tx, me, id, now);
    return draw((await estimateSheetOf(tx, me, id, now))!);
  });

/** Says where the file went. */
export const saveEstimatePdf = (id: string): Promise<Result<string>> =>
  savePaper(loadEstimateDrawing, (draw) => numberAndDraw(draw)(id));

const noteWritten = action(z.string(), (tx, _me, id, now) => estimates.noteEstimateEmailed(tx, id, now));

/** Opens the email in the person's own mail app, then remembers when. */
export async function writeEstimateEmail(sheet: EstimateSheet, email: string): Promise<Result<void>> {
  const opened = await openEmail(estimateEmail(sheet, email), email || sheet.to.name, " and add the PDF");
  return opened.ok ? noteWritten(sheet.id) : opened;
}

const said = z.object({
  id: z.string(),
  answer: z.enum(["accepted", "declined"]).nullable(),
  agreed: z.record(z.string(), z.number().int()).default({}),
});
export const answer = action(said, (tx, _me, { id, answer, agreed }, now) =>
  estimates.answerEstimate(tx, id, answer, now, agreed),
);

export const removeEstimate = action(z.string(), (tx, _me, id) => estimates.deleteEstimate(tx, id));

export const copyToNewVersion = action(z.string(), (tx, me, id, now) => estimates.newVersion(tx, me, id, now));

const project = z.object({
  id: z.string(),
  name: z.string().trim().min(1, "Give the project a name.").max(160, "That name is too long."),
  bills: z.enum(["price", "hours"]),
});
export const makeProject = action(project, (tx, me, { id, ...agreed }, now) => startProject(tx, me, id, agreed, now));

const deposit = z.object({
  id: z.string(),
  amount: z.string().transform((text, context) => {
    const read = parseMoney(text);
    if (read) return read;
    context.addIssue({ code: "custom", message: "Enter an amount, such as 250 or 99.50." });
    return z.NEVER;
  }),
});
export const putDepositOn = action(deposit, (tx, me, { id, amount }, now) => billDeposit(tx, me, id, amount, now));

export const takeDepositOffDraft = action(z.string(), (tx, me, id, now) => takeDepositOff(tx, me, id, now));
