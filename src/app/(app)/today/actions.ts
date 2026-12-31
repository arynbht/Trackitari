"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import { asUser } from "@/db/client";
import { messageFrom, type Result } from "@/server/action";
import { logFailure } from "@/server/log";
import { requireMember } from "@/server/member";
import { GUIDE_COOKIE } from "@/server/setup-guide";
import { countNote, keepNote, noteFrom, titlesBehind } from "@/server/work-note";

/** Not a `memberAction`: Claude takes seconds to answer, and the database shouldn't wait for it. */
export async function writeNote(raw: string): Promise<Result<unknown>> {
  const member = await requireMember();
  const id = z.uuid().parse(raw);
  try {
    const titles = await asUser(member.userId, (tx) => titlesBehind(tx, member, id));
    await countNote(member);
    const note = await noteFrom(titles);
    await asUser(member.userId, (tx) => keepNote(tx, member, id, note));
    refresh();
    return { ok: true, data: undefined };
  } catch (error) {
    const message = messageFrom(error);
    if (!message) logFailure("Writing a note failed", error);
    return { ok: false, error: message ?? "That didn't work. Try again." };
  }
}

const A_YEAR = 365 * 24 * 60 * 60;

export async function hideGuide(): Promise<void> {
  const member = await requireMember();
  (await cookies()).set(GUIDE_COOKIE, member.workspaceId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: A_YEAR,
  });
  refresh();
}
