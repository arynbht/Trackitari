import { daysBetween } from "./time";

/** How old unbilled work is, in the steps an accountant would use. */
export const AGES = ["Last 30 days", "31 to 60 days", "61 to 90 days", "Over 90 days"] as const;

/** Which of `AGES` a day falls in, seen from today. */
export function ageOf(day: string, today: string): number {
  const days = daysBetween(day, today);
  if (days <= 30) return 0;
  if (days <= 60) return 1;
  return days <= 90 ? 2 : 3;
}
