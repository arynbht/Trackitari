import { z } from "zod";
import { parseQuickAdd } from "@/domain/quick-add";
import { Refusal } from "@/data/refusal";
import * as time from "@/data/time";
import { action, read } from "@/ui/app";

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

export const quickAdd = action(z.object({ text: z.string().max(300), date }), async (tx, me, { text, date }, now) => {
  const said = parseQuickAdd(text, await time.openProjects(tx));
  if (!said.ok) throw new Refusal(said.error);
  return time.addEntry(tx, me, { ...said, date }, now);
});

/** A null id is new time. */
export const saveEntry = action(entry.extend({ id: id.nullable() }), async (tx, me, { id, ...input }, now) => {
  if (id) await time.changeEntry(tx, me, id, input, now);
  else await time.addEntry(tx, me, input, now);
});

export const setLength = action(entry.pick({ minutes: true }).extend({ id }), (tx, me, input, now) =>
  time.changeLength(tx, me, input.id, input.minutes, now),
);

export const removeEntry = action(id, (tx, _me, entryId) => time.deleteEntry(tx, entryId));

export const start = action(entry.pick({ projectId: true, note: true, taskId: true }), (tx, me, input, now) =>
  time.startTimer(tx, me, input.projectId, input.note, now, input.taskId ?? null),
);

export const stop = action(z.null(), (tx, _me, _none, now) => time.stopTimer(tx, now));

export const accept = action(z.object({ id, projectId: id.optional() }), (tx, me, input, now) =>
  time.acceptSuggestion(tx, me, input.id, now, input.projectId),
);

export const dismiss = action(id, (tx, _me, draftId, now) => time.dismissSuggestion(tx, draftId, now));

/** The list behind the project picker, with each project's unfinished tasks, loaded when a window that needs it opens. */
export const projectChoices = () => read((tx) => time.timeProjects(tx));
