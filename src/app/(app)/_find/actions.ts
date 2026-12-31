"use server";

import { z } from "zod";
import { asUser } from "@/db/client";
import { parseQuickAdd } from "@/domain/quick-add";
import { formatMinutes, localDate } from "@/domain/time";
import { memberAction, Refusal } from "@/server/action";
import { now } from "@/server/clock";
import { find, type Found } from "@/server/find";
import { requireMember } from "@/server/member";
import { addEntry, openProjects } from "@/server/time";

const words = z.string().trim().max(300);

/** `add` says what the words would log, when they read as time. */
export type Answer = { add: { title: string; detail: string } | null; found: Found[] };

export async function look(raw: string): Promise<Answer> {
  const member = await requireMember();
  const text = words.parse(raw);
  return asUser(member.userId, async (tx) => {
    const projects = await openProjects(tx, member);
    const read = parseQuickAdd(text, projects);
    const project = read.ok ? projects.find((p) => p.id === read.projectId) : null;
    return {
      add:
        read.ok && project
          ? {
              title: `Add ${formatMinutes(read.minutes)} to ${project.clientName}`,
              detail: [project.name, read.note].filter(Boolean).join(": "),
            }
          : null,
      found: await find(tx, member, text),
    };
  });
}

/** Logs the words as time on the person's own today. */
export const addTime = memberAction(words, async (tx, member, text) => {
  const read = parseQuickAdd(text, await openProjects(tx, member));
  if (!read.ok) throw new Refusal(read.error);
  return addEntry(tx, member, { ...read, date: localDate(now(), member.timezone) }, now());
});
