import { addDays, weekStart } from "./time";

export type DayWork = { date: string; minutes: number; billableMinutes: number };

export type YearDay = { date: string; inYear: boolean; minutes: number };
export type YearWeek = { monday: string; minutes: number; daysWorked: number; days: YearDay[] };
export type YearMonth = { month: string; daysWorked: number; minutes: number; billableMinutes: number };

/** The year to show for `?year=`. Anything but a past or present year means this one. */
export function yearFrom(param: string | null, today: string): number {
  const thisYear = Number(today.slice(0, 4));
  const asked = /^(19[7-9]|20\d)\d$/.test(param ?? "") ? Number(param) : thisYear;
  return Math.min(asked, thisYear);
}

/** Every week a year touches, from a Monday. A week's total counts only its days in the year. */
export function weeksOf(year: number, work: DayWork[]): YearWeek[] {
  const minutesOn = new Map(work.map(({ date, minutes }) => [date, minutes]));
  const weeks: YearWeek[] = [];
  for (let monday = weekStart(`${year}-01-01`); monday <= `${year}-12-31`; monday = addDays(monday, 7)) {
    const days = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(monday, i);
      const inYear = date.startsWith(`${year}-`);
      return { date, inYear, minutes: inYear ? (minutesOn.get(date) ?? 0) : 0 };
    });
    weeks.push({
      monday,
      days,
      minutes: days.reduce((sum, day) => sum + day.minutes, 0),
      daysWorked: days.filter((day) => day.minutes > 0).length,
    });
  }
  return weeks;
}

/** The months of a year that had any work in them. */
export const monthsOfWork = (work: DayWork[]): YearMonth[] =>
  [...Map.groupBy(work, ({ date }) => date.slice(0, 7))]
    .map(([month, days]) => ({
      month,
      daysWorked: days.length,
      minutes: days.reduce((sum, day) => sum + day.minutes, 0),
      billableMinutes: days.reduce((sum, day) => sum + day.billableMinutes, 0),
    }))
    .sort((a, b) => a.month.localeCompare(b.month));

/** The minutes of a week, over the weeks that had any work. */
export function usualWeek(weeks: YearWeek[]): number {
  const worked = weeks.filter((week) => week.minutes > 0);
  return worked.length ? Math.round(worked.reduce((sum, week) => sum + week.minutes, 0) / worked.length) : 0;
}
