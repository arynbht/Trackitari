"use client";

import { useState } from "react";
import { formatMoney, parseMoney } from "@/domain/money";
import type { InvoiceDocument } from "@/server/document";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { removeLine, saveLine } from "../actions";
import styles from "./invoice.module.css";

type Line = InvoiceDocument["lines"][number];

export function LineActions({ invoiceId, line }: { invoiceId: string; line: Line }) {
  const [open, setOpen] = useState(false);
  const { run, busy, error } = useAction();
  const name = line.description || "Work";
  return (
    <>
      <Button look="text" aria-label={`Reword ${name}`} onClick={() => setOpen(true)}>
        Reword
      </Button>
      <Button
        look="text"
        disabled={busy}
        aria-label={`Take off ${name}`}
        onClick={() => run(() => removeLine({ invoiceId, lineId: line.id }))}
      >
        Take off
      </Button>
      <Problem>{error}</Problem>
      <Dialog open={open} onClose={() => setOpen(false)} title="Reword this line">
        <LineForm invoiceId={invoiceId} line={line} onDone={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

export function AddLine({ invoiceId }: { invoiceId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.addLine}>
      <Button look="text" onClick={() => setOpen(true)}>
        Add a line of your own
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Add a line">
        <LineForm invoiceId={invoiceId} onDone={() => setOpen(false)} />
      </Dialog>
    </div>
  );
}

function LineForm({ invoiceId, line, onDone }: { invoiceId: string; line?: Line; onDone: () => void }) {
  const [description, setDescription] = useState(line?.description ?? "");
  const [amount, setAmount] = useState(line ? formatMoney(line.amountCents).replace("$", "") : "");
  const { run, busy, error } = useAction();
  const hourly = Boolean(line?.minutes);
  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        const amountCents = hourly ? undefined : (parseMoney(amount) ?? NaN);
        run(() => saveLine({ invoiceId, id: line?.id, description, amountCents }), onDone);
      }}
    >
      <TextField
        label="What it is for"
        value={description}
        onChange={(event) => setDescription(event.target.value)}
        hint={hourly ? "The hours and the amount come from the time itself." : undefined}
        autoFocus
      />
      {hourly ? null : (
        <TextField
          label="Amount"
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
        />
      )}
      <Problem>{error}</Problem>
      <Button look="main" type="submit" disabled={busy}>
        {line ? "Save the line" : "Add the line"}
      </Button>
    </form>
  );
}
