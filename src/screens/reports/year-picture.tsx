import type { CSSProperties } from "react";
import { monthName } from "@/domain/client-sky";
import { formatDate, formatMinutes } from "@/domain/time";
import type { YearWeek } from "@/domain/year-work";
import s from "./year-picture.module.css";

/** A year of weeks side by side: how long each was, and under it the seven days that made it up. */
export function YearPicture({ weeks, label }: { weeks: YearWeek[]; label: string }) {
  const most = Math.max(...weeks.map((week) => week.minutes));
  const longest = Math.max(...weeks.flatMap((week) => week.days.map((day) => day.minutes)));
  if (!most) return null;
  const best = weeks.findIndex((week) => week.minutes === most);
  return (
    <figure className={s.figure}>
      <figcaption>
        Each column is a week, from Monday down to Sunday. Taller is more hours, brighter is a longer day.
      </figcaption>
      <ol className={s.picture} aria-label={label} style={{ "--weeks": weeks.length } as CSSProperties}>
        {weeks.map((week, i) => (
          <li key={week.monday}>
            <span className="visually-hidden">{sayWeek(week)}</span>
            <span className={s.room} title={sayWeek(week)} aria-hidden="true">
              <span className={s.bar} style={{ height: `${(week.minutes / most) * 100}%` }}>
                {i === best ? <b data-late={i > weeks.length / 2 || undefined}>{formatMinutes(most)}</b> : null}
              </span>
            </span>
            {week.days.map(({ date, inYear, minutes }) => (
              <i
                key={date}
                aria-hidden="true"
                hidden={!inYear}
                title={`${formatDate(date, "long")}: ${minutes ? formatMinutes(minutes) : "no time"}`}
                data-worked={minutes > 0 || undefined}
                style={{ "--much": `${Math.round(30 + (minutes / longest) * 70)}%` } as CSSProperties}
              />
            ))}
            <span className={s.month} aria-hidden="true">
              {startsMonth(week) ? monthName(startsMonth(week)) : ""}
            </span>
          </li>
        ))}
      </ol>
    </figure>
  );
}

const sayWeek = ({ monday, minutes, daysWorked }: YearWeek) =>
  `Week of ${formatDate(monday)}: ${minutes ? `${formatMinutes(minutes)} on ${daysWorked} ${daysWorked === 1 ? "day" : "days"}` : "no time"}`;

/** The first day of a month that is in this week, or nothing. */
const startsMonth = ({ days }: YearWeek): string =>
  days.find(({ date, inYear }) => inYear && date.endsWith("-01"))?.date ?? "";
