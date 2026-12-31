import { z } from "zod";
import { readView, writeView, type LogView } from "@/domain/log-view";
import { localDate } from "@/domain/time";
import { logCsv } from "@/data/log-csv";
import { messageFrom, type Result } from "@/data/refusal";
import * as views from "@/data/saved-views";
import { changeMany, changeNote } from "@/data/time-changes";
import { logRows } from "@/data/time-log";
import { action, app, read } from "@/ui/app";

const id = z.uuid();
const ids = z.array(id).min(1, "Choose some time first.").max(1000, "Choose at most 1,000 entries at a time.");

export const saveNote = action(
  z.object({ id, note: z.string().trim().max(2000, "That note is too long.") }),
  (tx, _me, input) => changeNote(tx, input.id, input.note),
);

const change = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("project"), projectId: z.uuid("Choose a project.") }),
  z.object({ kind: z.literal("task"), taskId: id.nullable() }),
  z.object({ kind: z.literal("billable"), billable: z.boolean() }),
  z.object({ kind: z.literal("delete") }),
]);

export const changeChosen = action(z.object({ ids, change }), (tx, _me, input) =>
  changeMany(tx, input.ids, input.change),
);

/** The address is read and written again, so what is kept is always one the log understands. */
export const saveView = action(
  z.object({
    name: z.string().trim().min(1, "Give the view a name.").max(80, "That name is too long."),
    query: z.string().max(2000),
  }),
  (tx, me, { name, query }, now) => {
    const params = Object.fromEntries(new URLSearchParams(query));
    const view = readView(params, localDate(now, me.timezone));
    return views.saveView(tx, { name, query: writeView(view) });
  },
);

export const deleteView = action(id, (tx, _me, viewId) => views.deleteView(tx, viewId));

/** Saves the time a view covers as a file, and says where it went. */
export async function downloadLog(view: LogView): Promise<Result<string>> {
  try {
    const { name, text } = await read(async (tx, me, now) => ({
      name: `time-${localDate(now, me.timezone)}.csv`,
      text: logCsv(await logRows(tx, me, view), me.currency),
    }));
    return { ok: true, data: await app().saveFile(name, new TextEncoder().encode(text)) };
  } catch (error) {
    return { ok: false, error: messageFrom(error) ?? "The file didn't save. Try again." };
  }
}
