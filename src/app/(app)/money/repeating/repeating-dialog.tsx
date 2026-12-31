"use client";

import { useState } from "react";
import type { RepeatingRow } from "@/server/repeating";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { SelectField, TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { saveRepeating } from "./actions";
import styles from "./repeating.module.css";

export type ClientChoice = { id: string; name: string; archived: boolean };

type FormProps = { clients: ClientChoice[]; bill?: RepeatingRow; onDone: () => void };
type Props = Omit<FormProps, "onDone"> & { open: boolean; onClose: () => void };

const DAYS = Array.from({ length: 28 }, (_, i) => i + 1);

/** 1 is "1st", 12 is "12th", 22 is "22nd". */
export function ordinal(day: number): string {
  const suffix = day > 10 && day < 14 ? "th" : (["th", "st", "nd", "rd"][day % 10] ?? "th");
  return `${day}${suffix}`;
}

/** Adds a repeating bill, or changes `bill` when one is given. */
export function RepeatingDialog({ open, onClose, clients, bill }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title={bill ? "Change this repeating bill" : "Add a repeating bill"}>
      <RepeatingForm clients={clients} bill={bill} onDone={onClose} />
    </Dialog>
  );
}

function RepeatingForm({ clients, bill, onDone }: FormProps) {
  const [fields, setFields] = useState(() => ({
    clientId: bill?.clientId ?? "",
    description: bill?.description ?? "",
    amount: bill ? String(bill.amountCents / 100) : "",
    dayOfMonth: String(bill?.dayOfMonth ?? 1),
  }));
  const { run, busy, error } = useAction();

  const field = (name: keyof typeof fields) => ({
    value: fields[name],
    onChange: (event: { target: { value: string } }) => setFields({ ...fields, [name]: event.target.value }),
  });

  const save = () =>
    run(() => saveRepeating({ id: bill?.id ?? null, ...fields, dayOfMonth: Number(fields.dayOfMonth) }), onDone);

  return (
    <form
      className={styles.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <SelectField label="Client" {...field("clientId")}>
        <option value="">Choose a client</option>
        {clients
          .filter((client) => !client.archived || client.id === bill?.clientId)
          .map((client) => (
            <option key={client.id} value={client.id}>
              {client.name}
            </option>
          ))}
      </SelectField>
      <TextField
        label="What it is for"
        maxLength={500}
        hint="The invoice line adds the month, such as Hosting, October 2026."
        {...field("description")}
      />
      <div className={styles.pair}>
        <TextField label="Amount" inputMode="decimal" {...field("amount")} />
        <SelectField label="Day of the month" {...field("dayOfMonth")}>
          {DAYS.map((day) => (
            <option key={day} value={day}>
              {ordinal(day)}
            </option>
          ))}
        </SelectField>
      </div>
      <Problem>{error}</Problem>
      <div>
        <Button look="main" type="submit" disabled={busy}>
          {bill ? "Save changes" : "Add repeating bill"}
        </Button>
      </div>
    </form>
  );
}
