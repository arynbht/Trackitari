/** How much someone wants to work or earn in a week, and how a week stands against it. */
import { formatMoney } from "./money";
import { addDays, formatDate, formatMinutes, weekStart } from "./time";
import { inARow } from "./today-words";

export type WeekTarget = {
  minutes: number | null;
  cents: number | null;
  /** Monday is 1 and Sunday is 7, as in "12345". */
  workDays: string;
  /** The days of this week they said they are off. */
  daysOff: string[];
};

/** The days of a week they usually work. */
export const workingDays = (monday: string, workDays: string): string[] =>
  Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter((_, i) => workDays.includes(String(i + 1)));

const weekday = (date: string) => formatDate(date, "long").split(",")[0] ?? "";

type Done = { monday: string; minutes: number; cents: number };

/** "18:30 of your 24:00, with Wednesday off. That leaves 5:30 for today and 1 more day." A day off takes its share away. */
export function targetWords(target: WeekTarget, { monday, minutes, cents }: Done, today: string, currency: string) {
  const days = workingDays(monday, target.workDays);
  const open = days.filter((day) => !target.daysOff.includes(day));
  const over = monday < weekStart(today);
  if (days.length && !open.length) return over ? "You were off all that week." : "You are off all week.";
  const share = days.length ? open.length / days.length : 1;
  const goals = [
    { done: minutes, wanted: target.minutes, say: formatMinutes, step: 1 },
    { done: cents, wanted: target.cents, say: (sum: number) => formatMoney(sum, currency), step: 100 },
  ].flatMap(({ wanted, step, ...goal }) =>
    wanted === null ? [] : [{ ...goal, wanted: share === 1 ? wanted : Math.round((wanted * share) / step) * step }],
  );
  const off = days.filter((day) => !open.includes(day)).map(weekday);
  const got = goals.map(({ done, wanted, say }) => `${say(done)} of your ${say(wanted)}`).join(" and ");
  const stands = `${got}${off.length ? `, with ${inARow(off)} off` : ""}.`;
  const left = goals.filter(({ done, wanted }) => done < wanted).map(({ done, wanted, say }) => say(wanted - done));
  if (!left.length) return `${stands} That is the whole week.`;
  const ahead = open.filter((day) => day >= today);
  if (over || !ahead.length) return stands;
  return `${stands} That leaves ${left.join(" and ")} for ${daysLeft(ahead, today)}.`;
}

function daysLeft(ahead: string[], today: string): string {
  const count = (days: number, more = "") => `${days} ${more}${days === 1 ? "day" : "days"}`;
  if (ahead[0] !== today) return count(ahead.length);
  return ahead.length === 1 ? "today" : `today and ${count(ahead.length - 1, "more ")}`;
}
