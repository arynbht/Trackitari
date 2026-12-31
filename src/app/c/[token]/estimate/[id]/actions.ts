"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { messageFrom } from "@/server/action";
import { answerEstimate } from "@/server/client-page";
import { logFailure } from "@/server/log";

/** Returns what went wrong, or null. The link is checked by the database. */
export async function answer(token: string, id: string, _: string | null, form: FormData): Promise<string | null> {
  const said = z.enum(["yes", "no"]).safeParse(form.get("answer"));
  if (!said.success || !z.uuid().safeParse(id).success) return "That didn't work. Reload the page and try again.";
  try {
    await answerEstimate(token, id, said.data === "yes");
  } catch (error) {
    const message = messageFrom(error);
    if (!message) logFailure("Answering an estimate failed", error);
    return message ?? "That didn't work. Try again.";
  }
  refresh();
  return null;
}
