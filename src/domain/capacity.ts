import { addDays } from "./time";

export type Load = { weekMinutes: number; workedMinutes: number; neededMinutes: number };

export type WeekLoad = { monday: string; roomMinutes: number; workedMinutes: number; taskMinutes: number };

export type Laid = { weeks: WeekLoad[]; laterMinutes: number };

/**
 * Lays what a person's tasks still need end to end into the room each week has left, this week
 * first. Tasks have no dates, so this says how much there is, and not when it will be done.
 */
export function layOut({ weekMinutes, workedMinutes, neededMinutes }: Load, monday: string, count: number): Laid {
  let left = neededMinutes;
  const weeks = Array.from({ length: count }, (_, i): WeekLoad => {
    const worked = i ? 0 : workedMinutes;
    const roomMinutes = Math.max(0, weekMinutes - worked);
    const taskMinutes = Math.min(left, roomMinutes);
    left -= taskMinutes;
    return { monday: addDays(monday, i * 7), roomMinutes, workedMinutes: worked, taskMinutes };
  });
  return { weeks, laterMinutes: left };
}
