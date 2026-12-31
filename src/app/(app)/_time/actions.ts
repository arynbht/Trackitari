"use server";

import { z } from "zod";
import { asUser } from "@/db/client";
import { parseQuickAdd } from "@/domain/quick-add";
import { memberAction, Refusal } from "@/server/action";
import { now } from "@/server/clock";
import { requireMember } from "@/server/member";
import * as time from "@/server/time";

const id = z.uuid();
const date = z.iso.date();
const note = z.string().trim().max(2000, "That note is too long.");
const entry = z.object({
  projectId: z.uuid("Choose a client."),
  date,
  start: z.number().int().min(0).max(1439).nullable(),
  minutes: z
    .number("Enter how long it took.")
    .int()
    .min(1, "Enter how long it took.")
    .max(1440, "That is longer than a day."),
  note,
});

export const quickAdd = memberAction(z.object({ text: z.string().max(300), date }), async (tx, member, input) => {
  const read = parseQuickAdd(input.text, await time.openProjects(tx, member));
  if (!read.ok) throw new Refusal(read.error);
  return time.addEntry(tx, member, { ...read, date: input.date }, now());
});

export const saveEntry = memberAction(entry.extend({ id: id.nullable() }), async (tx, member, { id, ...input }) => {
  if (id) await time.changeEntry(tx, member, id, input, now());
  else await time.addEntry(tx, member, input, now());
});

export const removeEntry = memberAction(id, (tx, member, entryId) => time.deleteEntry(tx, member, entryId));

export const start = memberAction(z.object({ projectId: z.uuid("Choose a client."), note }), (tx, member, input) =>
  time.startTimer(tx, member, input.projectId, input.note, now()),
);

export const stop = memberAction(z.null(), (tx, member) => time.stopTimer(tx, member, now()));

export const accept = memberAction(z.object({ id, projectId: id.optional() }), (tx, member, input) =>
  time.acceptSuggestion(tx, member, input.id, now(), input.projectId),
);

export const dismiss = memberAction(id, (tx, member, draftId) => time.dismissSuggestion(tx, member, draftId, now()));

/** The list behind the project picker, loaded when a window that needs it opens. */
export async function projectChoices() {
  const member = await requireMember();
  return asUser(member.userId, (tx) => time.openProjects(tx, member));
}
