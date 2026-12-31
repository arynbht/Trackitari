import Link from "next/link";
import { addDays, formatDate, weekStart } from "@/domain/time";
import styles from "./week-links.module.css";

type Props = { path: "/time" | "/team"; monday: string; today: string };

/** Steps through the weeks up to this one. */
export function WeekLinks({ path, monday, today }: Props) {
  const sunday = addDays(monday, 6);
  return (
    <nav className={styles.weeks} aria-label="Weeks">
      <Link href={`${path}?week=${addDays(monday, -7)}`}>Previous week</Link>
      <span>
        {formatDate(monday)} to {formatDate(sunday)}
      </span>
      {monday < weekStart(today) ? (
        <Link href={`${path}?week=${addDays(monday, 7)}`}>Next week</Link>
      ) : (
        <span role="link" aria-disabled="true">
          Next week
        </span>
      )}
    </nav>
  );
}
