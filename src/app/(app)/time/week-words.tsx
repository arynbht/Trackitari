import { formatDate } from "@/domain/time";
import type { ProjectWeek } from "@/domain/week";
import styles from "./week-grid.module.css";

export const weekday = (date: string) => formatDate(date, "long").split(",")[0];

export const cellName = (row: ProjectWeek, date: string) => `${row.clientName}, ${row.projectName}, ${weekday(date)}`;

export function ProjectName({ row }: { row: ProjectWeek }) {
  return (
    <span className={styles.project}>
      <i style={{ background: `var(--${row.color})` }} />
      <b>{row.clientName}</b> <span>{row.projectName}</span>
    </span>
  );
}
