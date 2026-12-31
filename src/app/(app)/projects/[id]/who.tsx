"use client";

import { useState } from "react";
import type { Route } from "next";
import Link from "next/link";
import { formatMoney } from "@/domain/money";
import { formatMinutes } from "@/domain/time";
import type { PersonWork } from "@/server/project-page";
import type { PersonRate } from "@/server/rates";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import parts from "../../clients/_parts/parts.module.css";
import { Section } from "../../clients/_parts/section";
import { typedAmount } from "../../clients/project-dialog";
import { saveRates } from "../actions";
import styles from "./project.module.css";

type Props = {
  projectId: string;
  people: PersonWork[];
  rates: PersonRate[];
  /** What someone without a rate of their own is billed at. Null when nothing here is billed by the hour. */
  usualCents: number | null;
  currency: string;
  /** The time log, showing this project. */
  log: string;
};

export function Who({ projectId, people, rates, usualCents, currency, log }: Props) {
  const [open, setOpen] = useState(false);
  const all = people.reduce((sum, { minutes }) => sum + minutes, 0);
  return (
    <Section
      title="Who worked on it"
      action={
        usualCents === null ? null : (
          <Button look="text" onClick={() => setOpen(true)}>
            Change rates
          </Button>
        )
      }
    >
      {people.length ? (
        <ul>
          {people.map(({ userId, name, minutes, cents, rates }) => (
            <li key={userId} className={styles.person}>
              <b>{name}</b>
              <div className={styles.meter} aria-hidden="true">
                <i style={{ width: `${(minutes / all) * 100}%` }} />
              </div>
              <b>
                <Link href={`${log}&person=${userId}` as Route} aria-label={`${formatMinutes(minutes)} by ${name}`}>
                  {formatMinutes(minutes)}
                </Link>
              </b>
              <span>{sayRates(rates, currency)}</span>
              <b>{cents ? formatMoney(cents, currency) : ""}</b>
            </li>
          ))}
        </ul>
      ) : (
        <p className={parts.none}>Nobody has logged time here yet.</p>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title="Rates on this project">
        <RatesForm projectId={projectId} rates={rates} usual={typedAmount(usualCents)} onDone={() => setOpen(false)} />
      </Dialog>
    </Section>
  );
}

/** Rates change along the way, and time keeps the one it was logged at. */
function sayRates(rates: PersonWork["rates"], currency: string): string {
  if (!rates) return "Not billable";
  const { low, high } = rates;
  if (low === high) return `${formatMoney(low, currency)} an hour`;
  return `${formatMoney(low, currency)} to ${formatMoney(high, currency)}`;
}

type RatesProps = Pick<Props, "projectId" | "rates"> & { usual: string; onDone: () => void };

function RatesForm({ projectId, rates, usual, onDone }: RatesProps) {
  const [typed, setTyped] = useState(() =>
    Object.fromEntries(rates.map(({ userId, rateCents }) => [userId, typedAmount(rateCents)])),
  );
  const { run, busy, error } = useAction();
  return (
    <form
      className={parts.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const people = rates.map(({ userId }) => ({ userId, rate: typed[userId] ?? "" }));
        run(() => saveRates({ projectId, people }), onDone);
      }}
    >
      <p>Hourly rates for this project only. Leave one empty to use the project&apos;s.</p>
      {rates.map(({ userId, name }) => (
        <label key={userId} className={styles.rate}>
          {name}
          <input
            inputMode="decimal"
            placeholder={usual}
            value={typed[userId] ?? ""}
            onChange={(event) => setTyped({ ...typed, [userId]: event.target.value })}
          />
        </label>
      ))}
      <p className={parts.aside}>Time already logged keeps its rate.</p>
      <Problem>{error}</Problem>
      <div>
        <Button look="main" type="submit" disabled={busy}>
          Save rates
        </Button>
      </div>
    </form>
  );
}
