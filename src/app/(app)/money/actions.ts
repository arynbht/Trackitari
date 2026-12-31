"use server";

import { z } from "zod";
import { formatMoney } from "@/domain/money";
import { formatDate } from "@/domain/time";
import { memberAction, Refusal, type Result } from "@/server/action";
import { newClientLink, turnOffClientLinks } from "@/server/client-links";
import { now } from "@/server/clock";
import { invoiceForMember } from "@/server/document";
import * as billing from "@/server/invoices";
import { creditInvoice } from "@/server/invoices-credits";
import { billPrice } from "@/server/invoices-prices";
import { sendMail, type Mail } from "@/server/mail";
import { recordGivenBack, recordPayment } from "@/server/payments";
import { logFailure } from "@/server/log";
import { closeCheckouts } from "@/server/stripe";

const id = z.uuid();
const cents = z.number("Enter an amount, such as 250 or 99.50.").int().min(0).max(1_000_000_000);
const text = z.string().trim().max(2000, "That is too long.");

export const draft = memberAction(id, (tx, member, clientId) => billing.draftInvoice(tx, member, clientId, now()));

/** From New: a client with nothing to bill yet gets an empty draft to write on. */
export const start = memberAction(z.uuid("Choose a client."), (tx, member, clientId) =>
  billing.draftInvoice(tx, member, clientId, now(), { emptyIsFine: true }),
);

export const draftPrice = memberAction(id, (tx, member, projectId) => billPrice(tx, member, projectId, now()));

const terms = z.object({
  id,
  termsDays: z.number("Enter a number of days.").int("Enter whole days.").min(0).max(365, "That is over a year."),
  discountCents: cents,
  taxBasisPoints: z.number("Enter a tax rate, such as 5.5.").int().min(0).max(10000, "Tax can't be over 100%."),
  note: text,
});
export const saveTerms = memberAction(terms, (tx, member, { id, ...input }) =>
  billing.updateDraft(tx, member, id, input),
);

const line = z.object({
  invoiceId: id,
  id: id.optional(),
  description: text.min(1, "Say what this line is for."),
  amountCents: cents.min(1, "Enter an amount, such as 250 or 99.50.").optional(),
});
export const saveLine = memberAction(line, (tx, member, { invoiceId, ...input }) =>
  billing.saveLine(tx, member, invoiceId, input),
);

export const removeLine = memberAction(z.object({ invoiceId: id, lineId: id }), (tx, member, input) =>
  billing.removeLine(tx, member, input.invoiceId, input.lineId),
);

export const deleteDraft = memberAction(id, (tx, member, invoiceId) => billing.deleteDraft(tx, member, invoiceId));

const finish = memberAction(id, async (tx, member, invoiceId) => {
  const number = await billing.sendInvoice(tx, member, invoiceId, now());
  const found = await invoiceForMember(tx, member, invoiceId);
  if (!found) throw new Error("The invoice went missing while it was being sent");
  const { document, client } = found;
  const url = await newClientLink(tx, member, client.id, now());
  const owed = formatMoney(document.totalCents, document.currency);
  const mail: Mail = {
    to: client.email,
    fromName: document.from.name,
    replyTo: member.email,
    subject: `Invoice ${number} from ${document.from.name}, ${owed}`,
    paragraphs: [
      `Hello ${document.to.name},`,
      `Here is invoice ${number} for ${owed}, due ${formatDate(document.dueDate, "long")}.`,
      ...(document.note ? [document.note] : []),
    ],
    link: { label: "See the invoice and pay", url },
    key: `invoice/${invoiceId}`,
    workspaceId: member.workspaceId,
  };
  return { number, url, mail };
});

export type Sent = { number: string; url: string; emailed: "yes" | "no" | "failed" | "limit" };

/**
 * Makes an invoice final, then emails it. The email goes after the invoice is saved: a mail
 * server that is down can't undo a number that was given out.
 */
export async function send(input: { id: string; email: boolean }): Promise<Result<Sent>> {
  const done = await finish(input.id);
  if (!done.ok) return done;
  const { mail, ...sent } = done.data;
  if (!input.email || !mail.to) return { ok: true, data: { ...sent, emailed: "no" } };
  try {
    await sendMail(mail);
    return { ok: true, data: { ...sent, emailed: "yes" } };
  } catch (error) {
    logFailure("Invoice email failed", error);
    return { ok: true, data: { ...sent, emailed: error instanceof Refusal ? "limit" : "failed" } };
  }
}

const voided = memberAction(
  z.object({ id, reason: text.min(1, "Say why, so it makes sense a year from now.") }),
  async (tx, member, input) => {
    await billing.voidInvoice(tx, member, input.id, input.reason, now());
    return member.workspaceId;
  },
);

/** Voids an invoice, then closes any card payment page still open for it. */
export async function cancel(input: { id: string; reason: string }): Promise<Result> {
  const done = await voided(input);
  if (!done.ok) return done;
  await closePages(input.id, done.data);
  return { ok: true, data: undefined };
}

async function closePages(invoiceId: string, workspaceId: string): Promise<void> {
  try {
    await closeCheckouts(invoiceId, workspaceId);
  } catch (error) {
    logFailure("Closing a payment page failed", error);
  }
}

const credited = memberAction(
  z.object({
    id,
    netCents: cents.min(1, "Enter an amount, such as 250 or 99.50.").nullable(),
    reason: text.min(1, "Say what it is for. Your client reads this."),
  }),
  async (tx, member, { id, ...input }) => ({
    creditId: await creditInvoice(tx, member, id, input, now()),
    workspaceId: member.workspaceId,
  }),
);

/** Credits an invoice, then closes payment pages that still ask for the amount from before. Gives the credit's id. */
export async function credit(input: { id: string; netCents: number | null; reason: string }): Promise<Result<string>> {
  const done = await credited(input);
  if (!done.ok) return done;
  await closePages(input.id, done.data.workspaceId);
  return { ok: true, data: done.data.creditId };
}

const payment = z.object({
  id,
  amountCents: cents.min(1, "Enter an amount, such as 250 or 99.50."),
  method: z.enum(["bank", "check", "cash", "card", "other"]),
  receivedOn: z.iso.date("Choose the day it arrived."),
  note: text,
});
const paid = memberAction(payment, async (tx, member, { id, ...input }) => {
  await recordPayment(tx, member, id, input, now());
  return member.workspaceId;
});

/** Records a payment, then closes card payment pages that still ask for the amount from before. */
export async function pay(input: z.input<typeof payment>): Promise<Result> {
  const done = await paid(input);
  if (!done.ok) return done;
  await closePages(input.id, done.data);
  return { ok: true, data: undefined };
}

export const giveBack = memberAction(payment, (tx, member, { id, ...input }) =>
  recordGivenBack(tx, member, id, input, now()),
);

export const clientLink = memberAction(id, (tx, member, clientId) => newClientLink(tx, member, clientId, now()));

export const closeClientLinks = memberAction(id, (tx, member, clientId) =>
  turnOffClientLinks(tx, member, clientId, now()),
);
