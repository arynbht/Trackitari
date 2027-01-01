import { z } from "zod";
import { saveSettings } from "@/data/settings";
import { startDay } from "@/data/start";
import { typedRate } from "@/data/typed";
import { action } from "@/ui/app";

export const computer = () => Intl.DateTimeFormat().resolvedOptions();

const typedStart = z
  .object({
    name: z.string().trim().max(120, "That name is too long."),
    rate: typedRate,
    currency: z.string(),
    clientName: z.string().trim().max(160, "That client’s name is too long."),
    clientRate: typedRate,
    color: z.enum(["sun", "coral", "sky", "mint", "lilac", "sand"], "Choose a colour."),
  })
  .refine(
    ({ clientName, clientRate }) => clientName || clientRate === null,
    "Give the client a name, or leave their rate empty.",
  );

export type TypedStart = z.input<typeof typedStart>;

export const startMyDay = action(typedStart, (tx, _me, typed) => {
  const { name, rate, currency, clientName, clientRate, color } = typed;
  const client = clientName ? { name: clientName, color, rateCents: clientRate } : null;
  return startDay(tx, { name, rateCents: rate, currency, timezone: computer().timeZone, client });
});

/** A tool connected before `Start my day` reads its times on this clock. */
export const keepThisClock = action(z.null(), (tx) => saveSettings(tx, { timezone: computer().timeZone }));
