import type { MonthEnd, ToRemind } from "@/data/reminders";
import { formatMoney } from "@/domain/money";
import type { ReminderKind } from "@/domain/reminder";
import { daysBetween, formatDate, formatMinutes } from "@/domain/time";
import { lateBy } from "./money-words";

const WRITE: Record<ReminderKind, string> = {
  soon: "Write a friendly note",
  first: "Write a reminder",
  second: "Write the second reminder",
  last: "Write the last reminder",
};

export const writeLabel = ({ next }: Pick<ToRemind, "next">): string => WRITE[next.kind];

const WROTE: Record<ReminderKind, string> = {
  soon: "a friendly note",
  first: "the first reminder",
  second: "the second reminder",
  last: "the last reminder",
};

/** "You wrote the first reminder on Dec 1, 2026." */
export function lastWritten({ written }: Pick<ToRemind, "written">): string | null {
  const last = written.at(-1);
  return last ? `You wrote ${WROTE[last.kind]} on ${formatDate(last.on, "full")}.` : null;
}

export function dueWords(dueDate: string, today: string): string {
  const days = daysBetween(today, dueDate);
  if (days < 0) return lateBy(dueDate, today);
  if (days === 0) return "due today";
  return days === 1 ? "due tomorrow" : `due in ${days} days`;
}

/** "Marsh Bakery is 9 days late on $940." */
export function owesWords({ clientName, balanceCents, currency, dueDate }: ToRemind, today: string): string {
  const money = formatMoney(balanceCents, currency);
  const when = dueWords(dueDate, today);
  return dueDate < today ? `${clientName} is ${when} on ${money}.` : `${money} from ${clientName} is ${when}.`;
}

/** "31:15 hours up to Dec 31 are not billed yet, $3,000." */
export const monthEndWords = ({ minutes, cents, lastDay }: MonthEnd, currency: string): string =>
  `${formatMinutes(minutes)} hours up to ${formatDate(lastDay)} are not billed yet, ${formatMoney(cents, currency)}.`;
