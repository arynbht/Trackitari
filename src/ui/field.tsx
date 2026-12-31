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
      <select
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={hint || error ? `${id}-more` : undefined}
        {...select}
      >
        {children}
      </select>
      {hint || error ? (
        <small id={`${id}-more`} className={error ? styles.error : undefined}>
          {error ?? hint}
        </small>
      ) : null}
    </div>
  );
}
