"use server";

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { asUser } from "@/db/client";
import { profiles } from "@/db/schema";
import { messageFrom } from "@/server/action";
import { currentUserId, rememberWorkspace } from "@/server/member";
import { newWorkspace } from "@/server/workspaces";

const isTimezone = (value: string) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

const input = z.object({
  name: z.string().trim().min(1).max(120),
  workspace: z.string().trim().min(1).max(120),
  timezone: z.string().refine(isTimezone).catch("UTC"),
});

export async function createWorkspace(_: string | null, form: FormData): Promise<string | null> {
  const userId = await currentUserId();
  if (!userId) redirect("/sign-in");
  const parsed = input.safeParse(Object.fromEntries(form));
  if (!parsed.success) return "Fill in both names.";
  const { name, workspace, timezone } = parsed.data;
  try {
    await asUser(userId, async (tx) => {
      await tx.update(profiles).set({ name, timezone }).where(eq(profiles.id, userId));
      await rememberWorkspace(await newWorkspace(tx, workspace, timezone));
    });
  } catch (error) {
    const message = messageFrom(error);
    if (!message) throw error;
    return message;
  }
  redirect("/today");
}
