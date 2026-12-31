import { Link } from "@/ui/link";
import { z } from "zod";
import { hideGuide, type Step } from "@/data/setup-guide";
import { action } from "@/ui/app";
import { Button } from "@/ui/button";
import styles from "./setup-guide.module.css";

const hide = action(z.null(), (tx) => hideGuide(tx));

export function SetupGuide({ steps }: { steps: Step[] }) {
  const next = steps.find((step) => !step.done);
  return (
    <section className={styles.guide}>
      <div className={styles.top}>
        <h2>Getting started</h2>
        <Button look="text" onClick={() => void hide(null)}>
          Hide this
        </Button>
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
