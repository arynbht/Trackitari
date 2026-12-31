import type { dayTotals } from "@/domain/day";
import { formatMoney } from "@/domain/money";
import { formatMinutes } from "@/domain/time";

/** "$471 earned today," and "and $82 about to slip by." Hours stand in where there is no rate. */
export function headline(totals: ReturnType<typeof dayTotals>, when: string, currency: string) {
  const { cents, minutes, missingCents, missingMinutes } = totals;
  const got = cents ? `${formatMoney(cents, currency)} earned` : `${formatMinutes(minutes)} logged`;
  if (!missingMinutes) return { title: `${got} ${when}.`, attention: null };
  const lost = missingCents ? formatMoney(missingCents, currency) : formatMinutes(missingMinutes);
  return { title: `${got} ${when},`, attention: `and ${lost} about to slip by.` };
}
