import { daysBetween } from "./time";

/** How old something is, in the steps an accountant would use. */
const ageOfDays = (days: number): number => (days <= 30 ? 0 : days <= 60 ? 1 : days <= 90 ? 2 : 3);

export const AGES = ["Last 30 days", "31 to 60 days", "61 to 90 days", "Over 90 days"] as const;

/** Which of `AGES` a day falls in, seen from today. */
export const ageOf = (day: string, today: string): number => ageOfDays(daysBetween(day, today));

export const LATENESS = ["Not late", "Up to 30 days late", "31 to 60 days", "61 to 90 days", "Over 90 days"] as const;

/** Which of `LATENESS` something due on a day falls in, seen from today. */
export const latenessOf = (dueDate: string, today: string): number =>
  dueDate >= today ? 0 : 1 + ageOf(dueDate, today);
