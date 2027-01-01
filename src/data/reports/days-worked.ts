import { asc, between, eq, isNotNull, and, sql } from "drizzle-orm";
import { monthName } from "@/domain/client-sky";
import type { Sheet } from "@/domain/sheet";
import { sumOf } from "@/domain/sheet";
import { formatMinutes } from "@/domain/time";
import { monthsOfWork, usualWeek, weeksOf, type DayWork } from "@/domain/year-work";
import type { Tx } from "../db";
import type { Me } from "../me";
import { projects, timeEntries } from "../schema";

const daysOfWork = (tx: Tx, year: number): Promise<DayWork[]> =>
  tx
    .select({
      date: timeEntries.workDate,
      minutes: sql<number>`sum(${timeEntries.minutes})`,
      billableMinutes: sql<number>`coalesce(sum(${timeEntries.minutes})
        filter (where ${timeEntries.billable} or ${projects.fixedCents} is not null), 0)`,
    })
    .from(timeEntries)
    .innerJoin(projects, eq(projects.id, timeEntries.projectId))
    .where(and(isNotNull(timeEntries.minutes), between(timeEntries.workDate, `${year}-01-01`, `${year}-12-31`)))
    .groupBy(timeEntries.workDate)
    .orderBy(asc(timeEntries.workDate));

/** Which days of a year were worked, and how long each week was. */
export async function daysReport(tx: Tx, me: Me, year: number) {
  const work = await daysOfWork(tx, year);
  const weeks = weeksOf(year, work);
  const rows = monthsOfWork(work).map(({ month, daysWorked, minutes, billableMinutes }) => ({
    key: month,
    href: `/time/month?month=${month}`,
    cells: [monthName(month, true), daysWorked, minutes, billableMinutes, Math.round(minutes / daysWorked)],
  }));
  const [days, minutes] = [sumOf(rows, 1), sumOf(rows, 2)];
  const sheet: Sheet = {
    title: `Days worked in ${year}`,
    about: ["Finished time in your log, by the day you worked. Hours behind a fixed price are billable too."],
    file: `Days worked ${year}`,
    days: [`${year}-01-01`, `${year}-12-31`],
    currency: me.currency,
    groups: [],
    columns: [
      { name: "Month", kind: "text" },
      { name: "Days worked", kind: "count" },
      { name: "Hours", kind: "hours" },
      { name: "Billable hours", kind: "hours" },
      { name: "Hours a day", kind: "hours" },
    ],
    sections: [{ group: [], rows }],
    total:
      rows.length > 1 && days && minutes
        ? ["The year", days, minutes, sumOf(rows, 3), Math.round(minutes / days)]
        : undefined,
  };
  const title = work.length
    ? `${work.length} ${work.length === 1 ? "day" : "days"} worked in ${year}, and ${formatMinutes(usualWeek(weeks))} in a usual week.`
    : `No time logged in ${year}.`;
  return { title, sheet, weeks };
}
