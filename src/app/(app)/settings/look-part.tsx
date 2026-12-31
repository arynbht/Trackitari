"use client";

import { useTransition } from "react";
import type { Look } from "@/server/look";
import { SelectField } from "@/ui/field";
import { saveLook } from "./actions";
import styles from "./settings.module.css";

export function LookPart({ look }: { look: Look }) {
  const [, change] = useTransition();
  return (
    <section className={styles.part}>
      <h2>Look</h2>
      <div className={styles.form}>
        <SelectField
          label="Light or dark"
          hint="Only on this device. Invoices are always white."
          defaultValue={look}
          onChange={({ target }) => change(() => saveLook(target.value))}
        >
          <option value="device">Same as this device</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </SelectField>
      </div>
    </section>
  );
}
