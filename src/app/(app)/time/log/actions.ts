"use server";

import { z } from "zod";
import { readView, writeView } from "@/domain/log-view";
import { localDate } from "@/domain/time";
import { memberAction } from "@/server/action";
import { now } from "@/server/clock";
import * as views from "@/server/saved-views";
import { changeMany, changeNote } from "@/server/time-changes";

const id = z.uuid();
const ids = z.array(id).min(1, "Choose some time first.").max(1000, "Choose at most 1,000 entries at a time.");

export const saveNote = memberAction(
  z.object({ id, note: z.string().trim().max(2000, "That note is too long.") }),
  (tx, member, input) => changeNote(tx, member, input.id, input.note),
);

const change = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("project"), projectId: z.uuid("Choose a project.") }),
  z.object({ kind: z.literal("task"), taskId: id.nullable() }),
  z.object({ kind: z.literal("billable"), billable: z.boolean() }),
  z.object({ kind: z.literal("delete") }),
]);

export const changeChosen = memberAction(z.object({ ids, change }), (tx, member, input) =>
  changeMany(tx, member, input.ids, input.change),
);

/** The address is read and written again, so what is kept is always one the log understands. */
export const saveView = memberAction(
  z.object({
    name: z.string().trim().min(1, "Give the view a name.").max(80, "That name is too long."),
    query: z.string().max(2000),
  }),
  (tx, member, { name, query }) => {
    const params = Object.fromEntries(new URLSearchParams(query));
    const view = readView(params, localDate(now(), member.timezone), member.canManage);
    return views.saveView(tx, member, { name, query: writeView(view) });
  },
);

export const deleteView = memberAction(id, (tx, member, viewId) => views.deleteView(tx, member, viewId));
