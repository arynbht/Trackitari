"use client";

import { useState } from "react";
import { formatMoney, parseMoney } from "@/domain/money";
import type { InvoiceDocument } from "@/server/document";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { SelectField, TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { pay, send, type Sent } from "../actions";
import { CopyLink } from "@/ui/copy-link";
import styles from "./invoice.module.css";

type Props = { invoice: InvoiceDocument; clientEmail: string; today: string };

/** The one thing to do next: send a draft, or record money that came in. */
export function MainAction({ invoice, clientEmail, today }: Props) {
  // Kept here, because the page turns from draft to sent under the open window.
  const [sent, setSent] = useState<Sent | null>(null);
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
    setSent(null);
  };
  const draft = invoice.status === "draft";
  if (!draft && !sent && invoice.balanceCents <= 0) return null;
  if (invoice.status === "void") return null;
  const sending = draft || sent !== null;
  return (
    <>
      <Button look="main" onClick={() => setOpen(true)}>
        {draft ? "Send invoice" : "Record a payment"}
      </Button>
      <Dialog
        open={open}
        onClose={close}
        title={sent ? `${sent.number} is ready` : sending ? `Send this to ${invoice.to.name}?` : "Record a payment"}
      >
        {sent ? (
          <Outcome sent={sent} email={clientEmail} />
        ) : sending ? (
          <SendForm invoice={invoice} email={clientEmail} onSent={setSent} />
        ) : (
          <PaymentForm invoice={invoice} today={today} onDone={close} />
        )}
      </Dialog>
    </>
  );
}

function SendForm({ invoice, email, onSent }: { invoice: InvoiceDocument; email: string; onSent: (s: Sent) => void }) {
  const { run, busy, error } = useAction();
  const go = (withEmail: boolean) => run(() => send({ id: invoice.id, email: withEmail }), onSent);
  return (
    <div className={styles.form}>
      <p>
        It gets a number and today&apos;s date, for {formatMoney(invoice.totalCents, invoice.currency)}. After that it
        can be voided, but not changed.
      </p>
      <Problem>{error}</Problem>
      <div className={styles.choices}>
        {email ? (
          <Button look="main" disabled={busy} onClick={() => go(true)}>
            Email it to {email}
          </Button>
        ) : (
          <p>{invoice.to.name} has no email address yet, so you will get a link to send yourself.</p>
        )}
        <Button look={email ? "second" : "main"} disabled={busy} onClick={() => go(false)}>
          Just give me the link
        </Button>
      </div>
    </div>
  );
}

const OUTCOME = {
  yes: (email: string) => `It is on its way to ${email}. They can also open it from this link.`,
  no: () => "Send this link to your client. It opens their page, with every invoice you have sent them.",
  limit: (email: string) =>
    `The invoice is final, but it wasn't emailed: today's 100 emails have all gone out. Send ${email} this link instead.`,
  failed: (email: string) =>
    `The invoice is final, but the email to ${email} didn't go out. Send them this link instead.`,
};

const Outcome = ({ sent, email }: { sent: Sent; email: string }) => (
  <div className={styles.form}>
    <p>{OUTCOME[sent.emailed](email)}</p>
    <CopyLink url={sent.url} />
  </div>
);

const METHODS = [
  ["bank", "Bank transfer"],
  ["check", "Check"],
  ["cash", "Cash"],
  ["card", "Card"],
  ["other", "Something else"],
] as const;

function PaymentForm({ invoice, today, onDone }: { invoice: InvoiceDocument; today: string; onDone: () => void }) {
  const [amount, setAmount] = useState(formatMoney(invoice.balanceCents, invoice.currency).replace(/^\D+/, ""));
  const [method, setMethod] = useState<(typeof METHODS)[number][0]>("bank");
  const [receivedOn, setReceivedOn] = useState(today);
  const [note, setNote] = useState("");
  const { run, busy, error } = useAction();
  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        const amountCents = parseMoney(amount) ?? NaN;
        run(() => pay({ id: invoice.id, amountCents, method, receivedOn, note }), onDone);
      }}
    >
      <div className={styles.pair}>
        <TextField
          label="Amount"
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          autoFocus
        />
        <TextField
          label="Received on"
          type="date"
          max={today}
          value={receivedOn}
          onChange={(event) => setReceivedOn(event.target.value)}
        />
      </div>
      <SelectField
        label="How it came"
        value={method}
        onChange={(event) => setMethod(event.target.value as typeof method)}
      >
        {METHODS.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>
      <TextField
        label="Note, if you want one"
        placeholder="Check number 1042"
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      <Problem>{error}</Problem>
      <Button look="main" type="submit" disabled={busy}>
        Record the payment
      </Button>
    </form>
  );
}
