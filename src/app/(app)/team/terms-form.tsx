"use client";

import { useState, type FormEvent } from "react";
import { formatMoney } from "@/domain/money";
import type { Terms } from "@/server/people";
import { Button } from "@/ui/button";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { setTerms } from "./actions";
import styles from "./team.module.css";

const inHours = (minutes: number) => String(Math.round((minutes / 60) * 100) / 100);

/** A person's pay and week in a few words. */
export function sayTerms(terms: Terms | undefined, currency: string): string {
  if (!terms) return "Pay and hours not set";
  const { contractor, payCents, weekMinutes } = terms;
  const pay = payCents === null ? "no pay set" : `${formatMoney(payCents, currency)} an hour`;
  return `${contractor ? "Contractor" : "On the team"}, ${pay}, ${inHours(weekMinutes)} hours a week`;
}

type Props = { userId: string; terms: Terms | undefined; onDone: () => void };

/** What someone is paid and how much they work. Only owners and managers ever see it. */
export function TermsForm({ userId, terms, onDone }: Props) {
  const [contractor, setContractor] = useState(terms?.contractor ?? false);
  const [pay, setPay] = useState(terms?.payCents == null ? "" : (terms.payCents / 100).toFixed(2).replace(/\.00$/, ""));
  const [weekHours, setWeekHours] = useState(inHours(terms?.weekMinutes ?? 40 * 60));
  const { run, busy, error } = useAction();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    run(() => setTerms({ userId, contractor, pay, weekHours }), onDone);
  };
  return (
    <form className={styles.form} noValidate onSubmit={submit}>
      <TextField
        label="Hours in their week"
        inputMode="decimal"
        value={weekHours}
        onChange={(event) => setWeekHours(event.target.value)}
      />
      <TextField
        label="Paid for an hour"
        inputMode="decimal"
        hint="Leave it empty and reports show no cost for them."
        value={pay}
        onChange={(event) => setPay(event.target.value)}
      />
      <label className={styles.check}>
        <input type="checkbox" checked={contractor} onChange={(event) => setContractor(event.target.checked)} />A
        contractor, paid for the time they log
      </label>
      <p>Only owners and managers see this. A new pay also changes what past hours cost in reports.</p>
      <Problem>{error}</Problem>
      <Button type="submit" look="main" disabled={busy}>
        Save pay and hours
      </Button>
    </form>
  );
}
