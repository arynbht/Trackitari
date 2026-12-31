"use server";

import { z } from "zod";
import { Refusal, memberAction } from "@/server/action";
import { removeFeed, saveFeed, syncCalendar } from "@/server/calendar";
import { now } from "@/server/clock";
import { addDevice, removeDevice } from "@/server/devices";
import { env } from "@/server/env";
import { catchUp } from "@/server/github/sync";

export const connectCalendar = memberAction(z.string().max(2000, "That address is too long."), saveFeed);

/** Reads the calendar now. It has its own connection, so it runs after the address is saved. */
export const readCalendar = memberAction(z.null(), async (_, member) => {
  if (env.demo) return;
  if (!(await syncCalendar(member, now()))) {
    throw new Refusal("That calendar couldn't be read. Check that you copied the secret address in iCal format.");
  }
});

export const disconnectCalendar = memberAction(z.null(), (tx, member) => removeFeed(tx, member));

export const checkGitHub = memberAction(z.null(), async (_, member) => {
  if (env.demo || !env.github) return;
  const { failed } = await catchUp(member.workspaceId, now());
  if (failed.length) throw new Refusal(`GitHub didn't answer for ${failed.join(", ")}. Try again in a few minutes.`);
});

const computer = z
  .string()
  .trim()
  .min(1, "Name the computer, such as “Work laptop”.")
  .max(80, "That name is too long.");
export const connectComputer = memberAction(computer, async (tx, member, name) => ({
  address: env.appUrl,
  key: await addDevice(tx, member, name),
}));

export const disconnectComputer = memberAction(z.uuid(), (tx, member, id) => removeDevice(tx, member, id, now()));
