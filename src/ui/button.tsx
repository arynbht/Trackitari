import type { ComponentProps } from "react";
import styles from "./button.module.css";

type Look = "main" | "second" | "text";

/** `main` once per view. `second` for the other choice. `text` inside rows. */
export function Button({
  look = "second",
  className = "",
  type = "button",
  ...props
}: ComponentProps<"button"> & { look?: Look }) {
  return <button type={type} className={`${styles.button} ${styles[look]} ${className}`} {...props} />;
}
