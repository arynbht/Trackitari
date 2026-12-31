import type { Tx } from "./db";
import { business } from "./schema";

/** What every page needs to know about whoever installed this: where their day is, and their money. */
export type Me = { timezone: string; currency: string };

export async function meOf(tx: Tx): Promise<Me> {
  const [row] = await tx.select({ timezone: business.timezone, currency: business.currency }).from(business);
  return row ?? { timezone: "UTC", currency: "USD" };
}
