import { CURRENCIES } from "@/domain/money";
import type { Tx } from "./db";
import { Refusal } from "./refusal";
import { business } from "./schema";

export type Settings = typeof business.$inferSelect;

export async function loadSettings(tx: Tx): Promise<Settings> {
  const [row] = await tx.select().from(business);
  if (!row) throw new Error("The data file has no business row");
  return row;
}

/** Changes only the settings given. */
export async function saveSettings(tx: Tx, input: Partial<Omit<Settings, "id">>): Promise<void> {
  if (input.timezone !== undefined) refuseUnknownTimeZone(input.timezone);
  if (input.currency !== undefined && !CURRENCIES.includes(input.currency)) {
    throw new Refusal("Choose a currency from the list.");
  }
  await tx.update(business).set(input);
}

/** Asks Intl rather than its list, which leaves out "UTC" and older names a computer may report. */
function refuseUnknownTimeZone(timeZone: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw new Refusal("Choose a time zone from the list.");
  }
}
