import { z } from "zod";
import { dayTotals, type Block, type DayBlocks } from "./day";
import { formatMoney } from "./money";
import { addDays, formatDate, formatMinutes, weekStart } from "./time";

export type MonthShare = { clientName: string; color: string; minutes: number };

export type MonthDay = { date: string; inMonth: boolean; minutes: number; cents: number; shares: MonthShare[] };

export type MonthWeek = { monday: string; days: MonthDay[]; minutes: number; cents: number };

const EARLIEST = "1970-02";

/** The month to show for `?month=`, as "2026-12". Anything but a past or present month means this one. */
export function monthFrom(param: unknown, today: string): string {
  const thisMonth = today.slice(0, 7);
  const asked = z.iso.date().safeParse(`${typeof param === "string" ? param : ""}-01`);
  if (!asked.success) return thisMonth;
  const month = asked.data.slice(0, 7);
  return month < EARLIEST || month > thisMonth ? thisMonth : month;
}

export function monthBeside(month: string, by: -1 | 1): string {
  return addDays(`${month}-01`, by === 1 ? 31 : -1).slice(0, 7);
}

/** The whole weeks a month touches, from a Monday to a Sunday. */
export function monthDays(month: string): { from: string; to: string } {
  const last = addDays(`${monthBeside(month, 1)}-01`, -1);
  return { from: weekStart(`${month}-01`), to: addDays(weekStart(last), 6) };
}

const logged = (block: Block) => block.kind === "done" || block.kind === "running";

function sharesOf(blocks: Block[]): MonthShare[] {
  const shares = new Map<string, MonthShare>();
  for (const { clientName, color, minutes } of blocks) {
    const share = shares.get(clientName) ?? { clientName, color, minutes: 0 };
    shares.set(clientName, { ...share, minutes: share.minutes + minutes });
  }
  return [...shares.values()].sort((a, b) => b.minutes - a.minutes || a.clientName.localeCompare(b.clientName));
}

/** The weeks of a month. A week's total counts only its days in the month, so the weeks add up to it. */
export function monthGrid(days: DayBlocks[], month: string): MonthWeek[] {
  const all = days.map(({ date, blocks }): MonthDay => {
    const done = blocks.filter(logged);
    const { minutes, cents } = dayTotals(done);
    return { date, inMonth: date.startsWith(month), minutes, cents, shares: sharesOf(done) };
  });
  return Array.from({ length: all.length / 7 }, (_, i) => {
    const week = all.slice(i * 7, i * 7 + 7);
    const mine = week.filter((day) => day.inMonth);
    return {
      monday: week[0]?.date ?? "",
      days: week,
      minutes: mine.reduce((sum, day) => sum + day.minutes, 0),
      cents: mine.reduce((sum, day) => sum + day.cents, 0),
    };
  });
}

export const monthName = (month: string, today: string): string => {
  const [name = "", year = ""] = [formatDate(`${month}-01`, "long").split(", ")[1]?.split(" ")[0], month.slice(0, 4)];
  return year === today.slice(0, 4) ? name : `${name} ${year}`;
};

export function monthHeadline(weeks: MonthWeek[], month: string, today: string, currency: string): string {
  const minutes = weeks.reduce((sum, week) => sum + week.minutes, 0);
  const cents = weeks.reduce((sum, week) => sum + week.cents, 0);
  const when = monthName(month, today);
  if (!minutes) return `Nothing logged in ${when}.`;
  return `${formatMinutes(minutes)} in ${when}${cents ? `, worth ${formatMoney(cents, currency)}` : ""}.`;
}
