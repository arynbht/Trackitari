import type { BudgetAlert } from "@/data/budgets";
import { Link } from "@/ui/link";
import styles from "./budget-alerts.module.css";

/** The projects whose budget is nearly or wholly gone, each with a bar of how much. */
export function BudgetAlerts({ alerts }: { alerts: BudgetAlert[] }) {
  if (!alerts.length) return null;
  return (
    <section className={styles.part} aria-labelledby="budgets">
      <h2 id="budgets">Budgets running out</h2>
      <ul>
        {alerts.map(({ projectId, name, used, says }) => (
          <li key={projectId} className={used >= 1 ? styles.gone : undefined}>
            <p>
              <Link href={`/projects/${projectId}`}>{name}</Link> {says}
            </p>
            <span className={styles.track} aria-hidden="true">
              <i style={{ width: `${Math.min(100, used * 100)}%` }} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
