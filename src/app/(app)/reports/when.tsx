import type { Route } from "next";
import Link from "next/link";
import { PERIOD_LABELS, type Span } from "@/domain/span";
import { Button } from "@/ui/button";
import { TextField } from "@/ui/field";
import styles from "./when.module.css";

type Props = {
  path: string;
  span: Span;
  /** What else the address says, kept when the time changes. */
  keep?: Record<string, string>;
};

/** Chooses the time a report is about: a period by name, or any two days. */
export function When({ path, span, keep = {} }: Props) {
  const rest = Object.entries(keep)
    .map(([name, value]) => `&${name}=${value}`)
    .join("");
  return (
    <div className={styles.when}>
      <nav aria-label="Period">
        {Object.entries(PERIOD_LABELS).map(([name, label]) => (
          <Link
            key={name}
            href={`${path}?period=${name}${rest}` as Route}
            aria-current={name === span.period || undefined}
          >
            {label}
          </Link>
        ))}
      </nav>
      <details open={span.period === "chosen"}>
        <summary>Other days</summary>
        <form action={path} key={`${span.from} ${span.to}`}>
          <TextField label="From" type="date" name="from" defaultValue={span.from} required />
          <TextField label="To" type="date" name="to" defaultValue={span.to} required />
          {Object.entries(keep).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <Button type="submit">Show these days</Button>
        </form>
      </details>
    </div>
  );
}
