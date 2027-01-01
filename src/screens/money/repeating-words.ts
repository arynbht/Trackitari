import type { RepeatingRow } from "@/data/repeating";
import { formatMoney } from "@/domain/money";
import { aMonthOf, ordinal } from "@/domain/repeat";
import { daysBetween, formatDate } from "@/domain/time";

const WHOLE = 100;

/** Hours are left out of the sum, because nobody knows them yet. */
export function headline(rows: RepeatingRow[], currency: string): string {
  if (!rows.length) return "Nothing repeats yet.";
  const running = rows.filter((row) => row.standing === "running");
  if (!running.length) return "No repeating bill is running.";
  const total = Math.round(running.reduce((sum, row) => sum + aMonthOf(row.amountCents, row.every), 0));
  if (!total) return "Hours go on a draft by themselves.";
  if (running.every((row) => row.every === "month")) return `${formatMoney(total, currency)} is billed every month.`;
  return `About ${formatMoney(Math.round(total / WHOLE) * WHOLE, currency)} is billed a month.`;
}

/** "Hosting and their hours" */
export function billsFor({ lines, withHours }: Pick<RepeatingRow, "lines" | "withHours">): string {
  const names = lines.map((line) => line.description);
  if (withHours) names.push(names.length ? "their hours" : "Their hours");
  return new Intl.ListFormat("en-US").format(names);
}

/** "On the 1st, next Jan 1". The year is said when that day comes up sooner in another year. */
export function whenDue({ standing, every, nextOn, endsOn }: RepeatingRow, today: string): string {
  if (standing === "ended") return `Ended ${formatDate(endsOn ?? nextOn, "full")}`;
  if (standing === "paused") return "Paused";
  const next = formatDate(nextOn, daysBetween(today, nextOn) >= 365 ? "full" : "short");
  const rhythm = every === "month" ? `On the ${ordinal(Number(nextOn.slice(8)))}` : `Every ${every}`;
  return `${rhythm}, next ${next}`;
}
