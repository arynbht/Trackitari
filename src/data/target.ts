import { and, asc, gte, lte } from "drizzle-orm";
import type { WeekTarget } from "@/domain/target";
import { addDays } from "@/domain/time";
import type { Tx } from "./db";
import { daysOff } from "./schema";
import { loadSettings, saveSettings } from "./settings";

const inWeek = (monday: string) => and(gte(daysOff.day, monday), lte(daysOff.day, addDays(monday, 6)));

/** What the person wants of a week, and which of its days they are off. Null when they set no target. */
export async function targetOf(tx: Tx, monday: string): Promise<WeekTarget | null> {
  const { targetMinutes, targetCents, workDays } = await loadSettings(tx);
  if (targetMinutes === null && targetCents === null) return null;
  const off = await tx.select().from(daysOff).where(inWeek(monday)).orderBy(asc(daysOff.day));
  return { minutes: targetMinutes, cents: targetCents, workDays, daysOff: off.map(({ day }) => day) };
}

/** Says which days of a week they are off, in place of what was said before. */
export async function saveDaysOff(tx: Tx, monday: string, days: string[]): Promise<void> {
  const inside = days.filter((day) => day >= monday && day <= addDays(monday, 6));
  await tx.delete(daysOff).where(inWeek(monday));
  if (inside.length) await tx.insert(daysOff).values(inside.map((day) => ({ day })));
  const { dayOff } = await loadSettings(tx);
  const takenBack = dayOff !== null && dayOff >= monday && dayOff <= addDays(monday, 6) && !inside.includes(dayOff);
  if (takenBack) await saveSettings(tx, { dayOff: null });
}
