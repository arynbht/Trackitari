"use client";

import { useId, useState, useTransition } from "react";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { saveClient } from "./actions";
import styles from "./clients.module.css";

/** A client as it is now, for changing it. */
type EditableClient = {
  id: string;
  name: string;
  email: string;
  address: string;
  color: string;
  rateCents: number | null;
  paymentTermsDays: number | null;
};

const COLORS = [
  { value: "sun", label: "Yellow" },
  { value: "coral", label: "Coral" },
  { value: "sky", label: "Sky" },
  { value: "mint", label: "Mint" },
  { value: "lilac", label: "Lilac" },
  { value: "sand", label: "Sand" },
];

type Props = { open: boolean; onClose: () => void; client?: EditableClient };

/** Adds a client, or changes `client` when one is given. */
export function ClientDialog({ open, onClose, client }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title={client ? "Change this client" : "Add a client"}>
      <ClientForm client={client} onDone={onClose} />
    </Dialog>
  );
}

function ClientForm({ client, onDone }: { client?: EditableClient; onDone: () => void }) {
  const [fields, setFields] = useState(() => ({
    name: client?.name ?? "",
    email: client?.email ?? "",
    address: client?.address ?? "",
    color: client?.color ?? "sun",
    rate: client?.rateCents == null ? "" : String(client.rateCents / 100),
    paymentDays: client?.paymentTermsDays?.toString() ?? "",
    firstProject: "",
  }));
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const addressId = useId();

  const field = (name: keyof typeof fields) => ({
    value: fields[name],
    onChange: (event: { target: { value: string } }) => setFields({ ...fields, [name]: event.target.value }),
  });

  const save = () =>
    startSaving(async () => {
      const result = await saveClient({ id: client?.id ?? null, ...fields });
      if (result.ok) onDone();
      else setError(result.error);
    });

  return (
    <form
      className={styles.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save();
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
        <Button look="main" type="submit" disabled={saving}>
          {client ? "Save client" : "Add client"}
        </Button>
      </div>
    </form>
  );
}
