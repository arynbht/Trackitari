import { formatDate, formatMinutes } from "@/domain/time";
import type { Plan } from "@/server/reports/capacity";
import styles from "./capacity-picture.module.css";

/** Each person's weeks as long as the hours they work, filled with what is done and what their tasks need. */
export function CapacityPicture({ plans }: { plans: Plan[] }) {
  const longest = Math.max(
    1,
    ...plans.flatMap((plan) => plan.weeks.map((week) => Math.max(plan.weekMinutes, week.workedMinutes))),
  );
  const part = (minutes: number) => `${(minutes / longest) * 100}%`;
  return (
    <figure className={styles.picture} aria-label="Each person's weeks">
      <figcaption>
        <i className={styles.worked} /> Worked
        <i className={styles.tasks} /> Tasks still need
        <i className={styles.room} /> Room left
      </figcaption>
      <ol className={styles.weeks} aria-hidden="true">
        {plans[0]?.weeks.map((week, i) => (
          <li key={week.monday}>{i ? formatDate(week.monday) : "This week"}</li>
        ))}
      </ol>
      {plans.map((plan) => (
        <div key={plan.userId} className={styles.person}>
          <p>
            <b>{plan.name}</b>
            <span>{formatMinutes(plan.weekMinutes)} a week</span>
          </p>
          <ol className={styles.weeks}>
            {plan.weeks.map(({ monday, workedMinutes, taskMinutes, roomMinutes }) => (
              <li key={monday}>
                <span className="visually-hidden">
                  Week of {formatDate(monday)}: {formatMinutes(workedMinutes)} worked, {formatMinutes(taskMinutes)} for
                  tasks, {formatMinutes(roomMinutes - taskMinutes)} left
                </span>
                <div className={styles.track} aria-hidden="true">
                  <i
                    className={styles.worked}
                    style={{ width: part(Math.min(workedMinutes, plan.weekMinutes)) }}
                    hidden={!workedMinutes}
                  />
                  <i
                    className={styles.over}
                    style={{ width: part(workedMinutes - plan.weekMinutes) }}
                    hidden={workedMinutes <= plan.weekMinutes}
                  />
                  <i className={styles.tasks} style={{ width: part(taskMinutes) }} hidden={!taskMinutes} />
                  <i
                    className={styles.room}
                    style={{ width: part(roomMinutes - taskMinutes) }}
                    hidden={roomMinutes <= taskMinutes}
                  />
                </div>
              </li>
            ))}
          </ol>
        </div>
      ))}
    </figure>
  );
}
