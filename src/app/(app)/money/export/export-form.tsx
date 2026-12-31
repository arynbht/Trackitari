"use client";

import { useState } from "react";
import type { Period } from "@/domain/period";
import { Button } from "@/ui/button";
import { TextField } from "@/ui/field";
import styles from "./export.module.css";

/** A plain form, so the browser saves the file itself. */
export function ExportForm({ periods }: { periods: (Period & { name: string })[] }) {
  const [{ from, to }, setPeriod] = useState<Period>(periods[0] ?? { from: "", to: "" });
  const wrong = from && to && from <= to ? null : "Choose a first and a last day, in that order.";
  return (
    <form className={styles.form} action="/money/export/file">
      <p>
        One CSV file with your invoices, credit notes, payments and expenses, for a spreadsheet or for the import of an
        accounting program.
      </p>
      <div role="group" aria-label="Quick choices" className={styles.quick}>
        {periods.map((period) => (
          <Button
            key={period.name}
            look="text"
            aria-pressed={period.from === from && period.to === to}
            onClick={() => setPeriod({ from: period.from, to: period.to })}
          >
            {period.name}
          </Button>
        ))}
      </div>
      <div className={styles.days}>
        <TextField
          label="First day"
          name="from"
          type="date"
          required
          value={from}
          onChange={(event) => setPeriod({ from: event.target.value, to })}
        />
        <TextField
          label="Last day"
          name="to"
          type="date"
          required
          value={to}
          onChange={(event) => setPeriod({ from, to: event.target.value })}
        />
      </div>
      <Button look="main" type="submit" disabled={wrong !== null}>
        Download the file
      </Button>
      <p role="status">{wrong}</p>
      <h2>What is in it</h2>
      <ul className={styles.notes}>
        <li>Invoices and credit notes go by the day on them, payments by the day they came in.</li>
        <li>Credit notes and refunds are below zero.</li>
        <li>A voided invoice keeps its number and comes to nothing, also in a month you exported before.</li>
        <li>Drafts are left out.</li>
      </ul>
    </form>
  );
}
