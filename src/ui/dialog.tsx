"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import styles from "./dialog.module.css";

const FIELDS = "input:not([type=hidden], [type=file]), select, textarea";

/** A window over the page. The browser keeps focus inside, and Escape closes it. */
export function Dialog({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (open && !dialog?.open) {
      dialog?.showModal();
      // With a mouse and keyboard people start typing. A finger would only bring the keyboard up over the window.
      if (window.matchMedia("(pointer: fine)").matches) dialog?.querySelector<HTMLElement>(FIELDS)?.focus();
    }
    if (!open && dialog?.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} className={styles.dialog} aria-labelledby={id} onClose={onClose}>
      {open ? (
        <>
          <header className={styles.head}>
            <h2 id={id}>{title}</h2>
            <button type="button" className={styles.close} onClick={onClose}>
              Close
            </button>
          </header>
          {children}
        </>
      ) : null}
    </dialog>
  );
}
