import { useId, type ComponentProps, type ReactNode } from "react";
import styles from "./field.module.css";

type Props = { label: string; hint?: ReactNode; error?: string | null; className?: string };

/** A labelled text box. The hint and the error are read out with it. */
export function TextField({
  label,
  hint,
  error,
  className = "",
  ...input
}: Props & Omit<ComponentProps<"input">, "className">) {
  const id = useId();
  return (
    <div className={`${styles.field} ${className}`}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={hint || error ? `${id}-more` : undefined}
        {...input}
      />
      {hint || error ? (
        <small id={`${id}-more`} className={error ? styles.error : undefined}>
          {error ?? hint}
        </small>
      ) : null}
    </div>
  );
}

/** Each system draws its own arrow and box round a list to pick from. This one is the same on all of them. */
const Chevron = () => (
  <svg viewBox="0 0 12 12" aria-hidden="true">
    <path d="m2.5 4.5 3.5 3.5 3.5-3.5" />
  </svg>
);

/** A labelled list to pick one from. */
export function SelectField({
  label,
  hint,
  error,
  className = "",
  children,
  ...select
}: Props & Omit<ComponentProps<"select">, "className">) {
  const id = useId();
  return (
    <div className={`${styles.field} ${className}`}>
      <label htmlFor={id}>{label}</label>
      <span className={styles.picker}>
        <select
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={hint || error ? `${id}-more` : undefined}
          {...select}
        >
          {children}
        </select>
        <Chevron />
      </span>
      {hint || error ? (
        <small id={`${id}-more`} className={error ? styles.error : undefined}>
          {error ?? hint}
        </small>
      ) : null}
    </div>
  );
}
