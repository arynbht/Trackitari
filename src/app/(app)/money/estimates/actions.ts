"use server";

import { z } from "zod";
import { memberAction } from "@/server/action";
import { newClientLink } from "@/server/client-links";
import { now } from "@/server/clock";
import * as estimates from "@/server/estimates";

const description = z.string().trim().min(1, "Say what each line is for.").max(2000, "That is too long.");
const cents = z.number().int().max(1_000_000_000, "That amount is too large.");

const line = z.union(
  [
    z.object({ description, minutes: z.number().int().min(1).max(600_000), rateCents: cents.min(0) }),
    z.object({ description, amountCents: cents.min(1) }),
  ],
  "A line needs a description, and hours with a rate or an amount.",
);

const estimate = z.object({
  id: z.uuid().nullable(),
  clientId: z.uuid("Choose a client."),
  title: z.string().trim(),
  validUntil: z.iso.date("Choose a day, or leave it empty.").nullable(),
  lines: z.array(line),
});

export const saveDraft = memberAction(estimate, (tx, member, input) => estimates.saveEstimate(tx, member, input));

/** Saves what is on the page and sends it in one step, so what was read is what goes. */
export const send = memberAction(estimate, async (tx, member, input) => {
  const id = await estimates.saveEstimate(tx, member, input);
  await estimates.sendEstimate(tx, member, id, now());
  const url = await newClientLink(tx, member, input.clientId, now());
  return { id, url };
});

export const linkAgain = memberAction(z.uuid(), (tx, member, id) => estimates.linkAgain(tx, member, id, now()));

export const deleteDraft = memberAction(z.uuid(), (tx, member, id) => estimates.deleteEstimate(tx, member, id));

export const startProject = memberAction(z.uuid(), (tx, member, id) => estimates.startProject(tx, member, id));
