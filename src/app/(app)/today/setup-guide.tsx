import Link from "next/link";
import type { Step } from "@/server/setup-guide";
import { Button } from "@/ui/button";
import { hideGuide } from "./actions";
import styles from "./setup-guide.module.css";

export function SetupGuide({ steps }: { steps: Step[] }) {
  const next = steps.find((step) => !step.done);
  return (
    <section className={styles.guide}>
      <div className={styles.top}>
        <h2>From here to your first invoice</h2>
        <form action={hideGuide}>
          <Button look="text" type="submit">
            Hide this
          </Button>
        </form>
      </div>
      <ol>
        {steps.map((step) => (
          <li key={step.title} data-done={step.done || undefined} data-next={step === next || undefined}>
            <span className={styles.tick}>
              <svg viewBox="0 0 16 16" aria-hidden="true">
                {step.done ? <path d="m3 8.5 3.4 3.4L13 5" /> : null}
              </svg>
            </span>
            <span>
              {step.done ? <b>{step.title}</b> : <Link href={step.href}>{step.title}</Link>}
              <small>{step.done ? "Done" : step.why}</small>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
