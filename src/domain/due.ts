import { addDays, daysBetween } from "./time";

export type Due = { id: string; dueDate: string; balanceCents: number };

export type Stack<T> = { dueDate: string; rows: T[]; cents: number; left: number };

export type DueLine<T> = { stacks: Stack<T>[]; ticks: { date: string; left: number }[]; todayLeft: number };

const MARGIN_DAYS = 6;

/**
 * Where unpaid invoices stand on a line of days, in hundredths of its width. Invoices due the same
 * day stack. Stacks closer than one block's width move apart, and all of them stay on the line.
 */
export function dueLine<T extends Due>(rows: T[], today: string, width: number): DueLine<T> {
  const dates = [...new Set(rows.map((r) => r.dueDate))].sort();
  const all = [today, ...dates].sort();
  const first = addDays(all[0] ?? today, -MARGIN_DAYS);
  const last = addDays(all.at(-1) ?? today, MARGIN_DAYS + 7);
  const span = daysBetween(first, last);
  const at = (date: string) => (daysBetween(first, date) / span) * 100;

  const lefts = dates.map(at);
  for (let i = 1; i < lefts.length; i++) lefts[i] = Math.max(lefts[i] ?? 0, (lefts[i - 1] ?? 0) + width);
  for (let i = lefts.length - 1, room = 100 - width; i >= 0; i--, room -= width) {
    lefts[i] = Math.max(0, Math.min(lefts[i] ?? 0, room));
  }

  const step = Math.max(1, Math.ceil(span / 56)) * 7;
  const ticks = [];
  for (let date = addDays(first, 2); date < last; date = addDays(date, step)) {
    // A date this close to today would sit under the word "Today".
    if (Math.abs(at(date) - at(today)) > 6) ticks.push({ date, left: at(date) });
  }
  return {
    stacks: dates.map((dueDate, i) => {
      const due = rows.filter((r) => r.dueDate === dueDate).sort((a, b) => b.balanceCents - a.balanceCents);
      return { dueDate, rows: due, cents: due.reduce((sum, r) => sum + r.balanceCents, 0), left: lefts[i] ?? 0 };
    }),
    ticks,
    todayLeft: at(today),
  };
}
