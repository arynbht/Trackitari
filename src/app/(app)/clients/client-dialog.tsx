"use client";

import { useId, useState } from "react";
import type { ClientDetails } from "@/server/projects";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { SelectField, TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import parts from "./_parts/parts.module.css";
import { saveClient } from "./actions";
import styles from "./clients.module.css";

const COLORS = [
  { value: "sun", label: "Yellow" },
  { value: "coral", label: "Coral" },
  { value: "sky", label: "Sky" },
  { value: "mint", label: "Mint" },
  { value: "lilac", label: "Lilac" },
  { value: "sand", label: "Sand" },
];

type Props = { open: boolean; onClose: () => void; client?: ClientDetails };

const STEPS = [5, 6, 10, 15, 30, 60];

/** Adds a client, or changes `client` when one is given. */
export function ClientDialog({ open, onClose, client }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title={client ? "Change this client" : "Add a client"}>
      <ClientForm client={client} onDone={onClose} />
    </Dialog>
  );
}

/** A client nothing has been agreed with yet. */
const NEW: Omit<ClientDetails, "id" | "noteRequired"> = {
  name: "",
  email: "",
  address: "",
  color: "sun",
  rateCents: null,
  paymentTermsDays: null,
  roundMinutes: null,
};

const fieldsOf = ({ name, email, address, color, rateCents, paymentTermsDays, roundMinutes }: typeof NEW) => ({
  name,
  email,
  address,
  color,
  rate: rateCents === null ? "" : String(rateCents / 100),
  paymentDays: paymentTermsDays?.toString() ?? "",
  roundMinutes: roundMinutes?.toString() ?? "",
  firstProject: "",
});

function ClientForm({ client, onDone }: { client?: ClientDetails; onDone: () => void }) {
  const [fields, setFields] = useState(() => fieldsOf(client ?? NEW));
  const [noteRequired, setNoteRequired] = useState(client?.noteRequired ?? false);
  const { run, busy, error } = useAction();
  const addressId = useId();

  const field = (name: keyof typeof fields) => ({
    value: fields[name],
    onChange: (event: { target: { value: string } }) => setFields({ ...fields, [name]: event.target.value }),
  });

  return (
    <form
      className={styles.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        run(() => saveClient({ id: client?.id ?? null, ...fields, noteRequired }), onDone);
      }}
    >
      <TextField label="Name" required maxLength={160} {...field("name")} />
      <TextField label="Email" type="email" hint="Where their invoices go." {...field("email")} />
      <div className={styles.address}>
        <label htmlFor={addressId}>Address</label>
        <textarea id={addressId} rows={3} maxLength={2000} {...field("address")} />
      </div>
      <fieldset className={styles.colors}>
        <legend>Colour</legend>
        {COLORS.map(({ value, label }) => (
          <label key={value} style={{ background: `var(--${value})` }}>
            <input
              type="radio"
              name="color"
              value={value}
              checked={fields.color === value}
              onChange={field("color").onChange}
            />
            {label}
          </label>
        ))}
      </fieldset>
      <div className={styles.pair}>
        <TextField label="Hourly rate" inputMode="decimal" {...field("rate")} />
        <TextField label="Days to pay" inputMode="numeric" {...field("paymentDays")} />
      </div>
      <p className={styles.aside}>
        Leave the rate or the days empty to use your usual ones.{client ? " Time already logged keeps its rate." : null}
      </p>
      <SelectField
        label="Round time up to"
        hint="Only what they are charged is rounded. Your own hours stay as they were."
        {...field("roundMinutes")}
      >
        <option value="">The same as everyone else</option>
        <option value="1">Never round</option>
        {STEPS.map((step) => (
          <option key={step} value={step}>
            {step === 60 ? "1 hour" : `${step} minutes`}
          </option>
        ))}
      </SelectField>
      <label className={parts.check}>
        <input type="checkbox" checked={noteRequired} onChange={(event) => setNoteRequired(event.target.checked)} />
        Every entry needs a note
      </label>
      {client ? null : (
        <TextField
          label="First project"
          placeholder="General"
          maxLength={160}
          hint="Time is logged against a project."
          {...field("firstProject")}
        />
      )}
      <Problem>{error}</Problem>
      <div>
        <Button look="main" type="submit" disabled={busy}>
          {client ? "Save client" : "Add client"}
        </Button>
      </div>
    </form>
  );
}
