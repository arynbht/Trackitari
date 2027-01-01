import { z } from "zod";
import { listClients } from "@/data/clients";
import type { Tx } from "@/data/db";
import { draftsInOtherMoney } from "@/data/drafts";
import type { Me } from "@/data/me";
import * as repeating from "@/data/repeating";
import { parseMoney } from "@/domain/money";
import { EVERY } from "@/domain/repeat";
import { localDate } from "@/domain/time";
import { action } from "@/ui/app";

export const loadRepeating = async (tx: Tx, me: Me, now: Date) => ({
  rows: await repeating.listRepeating(tx),
  clients: (await listClients(tx)).map(({ id, name, archived }) => ({ id, name, archived })),
  drafts: await draftsInOtherMoney(tx, me),
  currency: me.currency,
  today: localDate(now, me.timezone),
});

const line = z.object({
  description: z.string().trim().min(1, "Say what each line is for.").max(500, "That line is too long."),
  amountCents: z.string().transform((typed, context) => {
    const cents = parseMoney(typed);
    if (cents) return cents;
    context.addIssue({ code: "custom", message: "Enter an amount for each line, such as 250 or 99.50." });
    return z.NEVER;
  }),
});

const rhythm = z.discriminatedUnion("every", [
  z.object({ every: z.literal("month"), dayOfMonth: z.number().int().min(1).max(28) }),
  z.object({ every: z.enum(EVERY).exclude(["month"]), nextOn: z.iso.date("Choose the day of the next bill.") }),
]);

const bill = z.object({
  id: z.string().nullable(),
  clientId: z.string().min(1, "Choose a client."),
  lines: z.array(line),
  withHours: z.boolean(),
  endsOn: z
    .union([z.literal(""), z.iso.date()], "Choose the last day, or leave it empty.")
    .transform((day) => day || null),
  rhythm,
});

/** One that is due today goes on a draft at once. */
export const saveRepeating = action(bill, async (tx, me, input, now) => {
  await repeating.saveRepeating(tx, me, input, now);
  await repeating.billWhatIsDue(tx, me, now);
});

export const pause = action(z.string(), (tx, _me, id, now) => repeating.pauseRepeating(tx, id, now));

export const resume = action(z.string(), async (tx, me, id, now) => {
  await repeating.resumeRepeating(tx, me, id, now);
  await repeating.billWhatIsDue(tx, me, now);
});

export const end = action(z.string(), (tx, _me, id) => repeating.endRepeating(tx, id));
