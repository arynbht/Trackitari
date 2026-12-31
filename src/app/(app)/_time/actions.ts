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
  taskId: id.nullable().optional(),
});

/** `newId` is made by the device, so time it sends twice is logged once. */
const newId = id.optional();

export const quickAdd = memberAction(
  z.object({ text: z.string().max(300), date }),
  async (tx, member, { text, date }) => {
    const read = parseQuickAdd(text, await time.openProjects(tx, member));
    if (!read.ok) throw new Refusal(read.error);
    return time.addEntry(tx, member, { ...read, date }, now());
  },
);

export const saveEntry = memberAction(
  entry.extend({ id: id.nullable(), newId, owner: z.object({ userId: id, workspaceId: id }).optional() }),
  async (tx, member, { id, newId, owner, ...input }) => {
    if (owner && (owner.userId !== member.userId || owner.workspaceId !== member.workspaceId)) {
      throw new Refusal("Someone else, or another workspace, is open in this browser now. Reload the page first.");
    }
    if (id) await time.changeEntry(tx, member, id, input, now());
    else await time.addOrCorrect(tx, member, input, now(), newId);
  },
);

/**
 * Logs time a device kept while it was offline. False when someone else has signed in since, or
 * another workspace is open: then it isn't theirs to log.
 */
export const sendKept = memberAction(
  entry.extend({ newId: id, userId: id, workspaceId: id }),
  async (tx, member, { newId, userId, workspaceId, ...input }) => {
    if (member.userId !== userId || member.workspaceId !== workspaceId) return false;
    await time.addEntry(tx, member, input, now(), undefined, newId);
    return true;
  },
);

export const setLength = memberAction(entry.pick({ minutes: true }).extend({ id }), (tx, member, input) =>
  time.changeLength(tx, member, input.id, input.minutes, now()),
);

export const removeEntry = memberAction(id, (tx, member, entryId) => time.deleteEntry(tx, member, entryId));

export const start = memberAction(entry.pick({ projectId: true, note: true, taskId: true }), (tx, member, input) =>
  time.startTimer(tx, member, input.projectId, input.note, now(), input.taskId ?? null),
);

export const stop = memberAction(z.null(), (tx, member) => time.stopTimer(tx, member, now()));

export const accept = memberAction(z.object({ id, projectId: id.optional() }), (tx, member, input) =>
  time.acceptSuggestion(tx, member, input.id, now(), input.projectId),
);

export const dismiss = memberAction(id, (tx, member, draftId) => time.dismissSuggestion(tx, member, draftId, now()));

/** The list behind the project picker, with each project's unfinished tasks, loaded when a window that needs it opens. */
export async function projectChoices() {
  const member = await requireMember();
  return asUser(member.userId, (tx) => time.timeProjects(tx, member));
}
