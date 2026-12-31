import type { CSSProperties } from "react";
import { monthName, type SkyMonth, type TimeState } from "@/domain/client-sky";
import { formatMoney } from "@/domain/money";
import { formatMinutes } from "@/domain/time";
import styles from "./year-sky.module.css";

const STATES: Record<TimeState, string> = {
  paid: "Paid",
  sent: "Sent, not paid yet",
  open: "Not billed yet",
  free: "Not billable",
};
const ORDER: TimeState[] = ["paid", "sent", "open", "free"];

type Props = { months: SkyMonth[]; currency: string };

/** Twelve months with one client, side by side. */
export function YearSky({ months, currency }: Props) {
  const states = ORDER.filter((state) => months.some(({ blocks }) => blocks.some((block) => block.state === state)));
  if (!states.length) return null;
  const says = ({ cents, minutes }: SkyMonth) =>
    !cents ? formatMinutes(minutes) : formatMoney(Math.round(cents / 100) * 100, currency);
  return (
    <>
      <p className={styles.key}>
        {states.map((state) => (
          <span key={state}>
            <i className={styles[state]} />
            {STATES[state]}
          </span>
        ))}
        <span className={styles.hint}>Wider is more hours, taller is a higher rate.</span>
      </p>
      <ol className={styles.sky} aria-label="The last twelve months">
        {months.map((month) => (
          <li key={month.month} className={styles.month} style={{ "--tall": month.tall } as CSSProperties}>
            <span>{monthName(month.month)}</span>
            {month.minutes ? <b>{says(month)}</b> : null}
            {month.blocks.map(({ key, state, width, tall }) => (
              <i
                key={key}
                className={styles[state]}
                style={{ "--long": width / 100, "--tall": tall } as CSSProperties}
              />
            ))}
            <span className="visually-hidden">{sayMonth(month)}</span>
          </li>
        ))}
      </ol>
    </>
  );
}

function sayMonth({ minutes, blocks }: SkyMonth): string {
  if (!minutes) return "Nothing logged";
  return ORDER.flatMap((state) => {
    const sum = blocks.filter((block) => block.state === state).reduce((all, block) => all + block.minutes, 0);
    return sum ? `${STATES[state]}: ${formatMinutes(sum)}` : [];
  }).join(". ");
}
