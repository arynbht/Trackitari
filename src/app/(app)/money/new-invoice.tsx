"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatMoney } from "@/domain/money";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { SelectField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { start } from "./actions";
import styles from "./money.module.css";
import { useAsked } from "./use-asked";

/** `cents` is what is ready to bill them for. */
export type ToBill = { id: string; name: string; cents: number };

type Props = { clients: ToBill[]; currency: string };

/** Pick a client, then their draft opens. The address /money?new=invoice opens it too. */
export function NewInvoice({ clients, currency }: Props) {
  const { open, show, close, about } = useAsked("invoice");
  return (
    <>
      <Button onClick={show}>New invoice</Button>
      <Dialog open={open} onClose={close} title="New invoice">
        {clients.length ? (
          <ClientForm clients={clients} currency={currency} first={about("client")} onDone={close} />
        ) : (
          <div className={styles.form}>
            <p>An invoice needs a client to go to.</p>
            <Link href="/clients">Add a client</Link>
          </div>
        )}
      </Dialog>
    </>
  );
}

function ClientForm({ clients, currency, first, onDone }: Props & { first: string; onDone: () => void }) {
  const [clientId, setClientId] = useState(() => (clients.some(({ id }) => id === first) ? first : ""));
  const router = useRouter();
  const { run, busy, error } = useAction();
  const chosen = clients.find((client) => client.id === clientId);
  return (
    <form
      className={styles.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        run(
          () => start(clientId),
          (id) => {
            onDone();
            router.push(`/money/${id}` as Route);
          },
        );
      }}
    >
      <SelectField
        label="Client"
        value={clientId}
        onChange={(event) => setClientId(event.target.value)}
        hint={chosen && hintFor(chosen, currency)}
        autoFocus
      >
        <option value="">Choose a client</option>
        {clients.map((client) => (
          <option key={client.id} value={client.id}>
            {client.name}
          </option>
        ))}
      </SelectField>
      <Problem>{error}</Problem>
      <Button look="main" type="submit" disabled={busy}>
        Draft invoice
      </Button>
    </form>
  );
}

const hintFor = ({ name, cents }: ToBill, currency: string) =>
  cents
    ? `${formatMoney(cents, currency)} of finished work goes on it.`
    : `${name} has nothing waiting, so you write the lines yourself.`;
