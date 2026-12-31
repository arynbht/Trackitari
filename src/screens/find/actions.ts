import { z } from "zod";
import { parseQuickAdd } from "@/domain/quick-add";
import { formatMinutes, localDate } from "@/domain/time";
import { Refusal } from "@/data/refusal";
import { find, type Found } from "@/data/find";
import { addEntry, openProjects } from "@/data/time";
import { action, read } from "@/ui/app";

const words = z.string().trim().max(300);

/** `add` says what the words would log, when they read as time. */
export type Answer = { add: { title: string; detail: string } | null; found: Found[] };

export async function look(raw: string): Promise<Answer> {
  const text = words.parse(raw);
  return read(async (tx) => {
    const projects = await openProjects(tx);
    const said = parseQuickAdd(text, projects);
    const project = said.ok ? projects.find((p) => p.id === said.projectId) : null;
    return {
      add:
        said.ok && project
          ? {
              title: `Add ${formatMinutes(said.minutes)} to ${project.clientName}`,
              detail: [project.name, said.note].filter(Boolean).join(": "),
            }
          : null,
      found: await find(tx, text),
    };
  });
}

/** Logs the words as time on the person's own today. */
export const addTime = action(words, async (tx, me, text, now) => {
  const said = parseQuickAdd(text, await openProjects(tx));
  if (!said.ok) throw new Refusal(said.error);
  return addEntry(tx, me, { ...said, date: localDate(now, me.timezone) }, now);
});
