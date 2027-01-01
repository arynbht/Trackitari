import { z } from "zod";
import { saveSettings } from "@/data/settings";
import { typedRate } from "@/data/typed";
import { parseDistanceRate } from "@/domain/drive";
import { readLength } from "@/domain/length";
import { parseMoney } from "@/domain/money";
import { action } from "@/ui/app";

const paymentTermsDays = z
  .string()
  .trim()
  .refine((text) => /^\d{1,3}$/.test(text) && Number(text) <= 365, "Enter days to pay, from 0 to 365.")
  .transform(Number);

const you = z.object({
  person: z.string().trim().max(120, "That name is too long."),
  email: z
    .string()
    .trim()
    .pipe(z.union([z.literal(""), z.email("That email address isn't complete.")])),
  timezone: z.string(),
});

const business = z.object({
  name: z.string().trim().max(120, "That name is too long."),
  address: z.string().trim().max(2000, "That address is too long."),
});

const charging = z.object({
  rateCents: typedRate,
  currency: z.string(),
  roundMinutes: z
    .enum(["1", "5", "6", "10", "15", "30", "60"])
    .transform((step) => (step === "1" ? null : Number(step))),
  paymentTermsDays,
});

const driving = z.object({
  distanceUnit: z.enum(["mi", "km"]),
  distanceRate: z.string().transform((text, context) => {
    if (!text.trim()) return null;
    const rate = parseDistanceRate(text);
    if (rate) return rate;
    context.addIssue({ code: "custom", message: "Enter what each one comes to, such as 0.70." });
    return z.NEVER;
  }),
});

const reminding = z.object({
  remindInvoices: z.boolean(),
  remindMonthEnd: z.boolean(),
  remindNoTime: z.boolean(),
});

/** An empty box is no target. */
const wanted = (read: (text: string) => number | null, message: string, most = Infinity) =>
  z
    .string()
    .trim()
    .transform((text, context) => {
      if (!text) return null;
      const amount = read(text);
      if (amount && amount <= most) return amount;
      context.addIssue({ code: "custom", message });
      return z.NEVER;
    });

const WEEK_MINUTES = 7 * 24 * 60;
const week = z.object({
  hours: wanted(readLength, "Enter the hours of a week, such as 30, or leave it empty.", WEEK_MINUTES),
  money: wanted(parseMoney, "Enter an amount, such as 3000, or leave it empty."),
  workDays: z.string().regex(/^[1-7]*$/),
});

export const saveWeek = action(week, (tx, _me, { hours, money, workDays }) =>
  saveSettings(tx, { targetMinutes: hours, targetCents: money, workDays }),
);

export const saveReminding = action(reminding, (tx, _me, input) => saveSettings(tx, input));
export const saveYou = action(you, (tx, _me, input) => saveSettings(tx, input));
export const saveBusiness = action(business, (tx, _me, input) => saveSettings(tx, input));
export const saveCharging = action(charging, (tx, _me, input) => saveSettings(tx, input));
export const saveDriving = action(driving, (tx, _me, input) => saveSettings(tx, input));
