"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { parseMileRate, parseMoney } from "@/domain/money";
import { asUser } from "@/db/client";
import { memberAction } from "@/server/action";
import { LOOK_COOKIE, LOOKS } from "@/server/look";
import { rememberWorkspace, requireMember } from "@/server/member";
import * as secondStep from "@/server/second-step";
import * as settings from "@/server/settings";
import { newWorkspace, workspacesOf } from "@/server/workspaces";

const rate = z
  .string()
  .trim()
  .transform((text, context) => {
    if (!text) return null;
    const cents = parseMoney(text);
    if (cents !== null) return cents;
    context.addIssue({ code: "custom", message: "Enter the hourly rate as an amount, such as 120 or 95.50." });
    return z.NEVER;
  });

const paymentDays = z
  .string()
  .trim()
  .refine((text) => /^\d{1,3}$/.test(text) && Number(text) <= 365, "Enter days to pay, from 0 to 365.")
  .transform(Number);

const you = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(120, "That name is too long."),
  timezone: z.string(),
  githubLogin: z.string().trim(),
});

const business = z.object({
  name: z.string().trim().min(1, "Enter the business name.").max(120, "That name is too long."),
  address: z.string().trim().max(2000, "That address is too long."),
  currency: z.string(),
  timezone: z.string(),
  rate,
});

const invoices = z.object({
  paymentDays,
  invoicePrefix: z.string().max(12, "Use a prefix of 12 characters or fewer."),
  invoiceFooter: z.string().trim().max(2000, "That footer is too long."),
});

const time = z.object({
  round: z.enum(["1", "5", "6", "10", "15", "30", "60"]).transform((step) => (step === "1" ? null : Number(step))),
  mileRate: z
    .string()
    .trim()
    .transform((text, context) => {
      const tenths = text ? parseMileRate(text) : null;
      if (text && tenths === null) {
        context.addIssue({ code: "custom", message: "Enter what a mile pays as an amount, such as 0.70 or 0.725." });
        return z.NEVER;
      }
      return tenths;
    }),
});

export const saveYou = memberAction(you, settings.saveProfile);

export const saveBusiness = memberAction(business, (tx, member, { rate, ...input }) =>
  settings.saveWorkspace(tx, member, { ...input, defaultRateCents: rate }),
);

export const saveInvoices = memberAction(invoices, (tx, member, { paymentDays, ...input }) =>
  settings.saveWorkspace(tx, member, { ...input, paymentTermsDays: paymentDays }),
);

export const saveTime = memberAction(time, (tx, member, { round, mileRate }) =>
  settings.saveWorkspace(tx, member, { roundMinutes: round, mileRateTenths: mileRate }),
);

export const saveNotes = memberAction(z.boolean(), (tx, member, claudeNotes) =>
  settings.saveWorkspace(tx, member, { claudeNotes }),
);

const A_YEAR = 365 * 24 * 60 * 60;

/** Kept on the device: someone may want their phone dark and their desk light. */
export async function saveLook(raw: string): Promise<void> {
  const look = z.enum(LOOKS).parse(raw);
  (await cookies()).set(LOOK_COOKIE, look, { httpOnly: true, sameSite: "lax", path: "/", maxAge: A_YEAR });
  refresh();
}

export async function openWorkspace(raw: string): Promise<void> {
  const member = await requireMember();
  const mine = await asUser(member.userId, (tx) => workspacesOf(tx, member.userId));
  const chosen = mine.find(({ id }) => id === raw);
  if (chosen) await rememberWorkspace(chosen.id);
  redirect("/today");
}

const workspaceName = z.string().trim().min(1, "Enter a name for the workspace.").max(120, "That name is too long.");

export const startWorkspace = memberAction(workspaceName, async (tx, member, name) =>
  rememberWorkspace(await newWorkspace(tx, name, member.timezone)),
);

const factor = z.uuid();

export const addApp = memberAction(z.null(), () => secondStep.addApp());
export const confirmApp = memberAction(z.object({ id: factor, code: z.string().max(20) }), (_tx, _member, input) =>
  secondStep.confirmApp(input.id, input.code),
);
export const removeApp = memberAction(factor, (_tx, _member, id) => secondStep.removeApp(id));
