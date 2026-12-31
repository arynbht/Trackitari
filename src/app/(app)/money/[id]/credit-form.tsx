"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { taxOn } from "@/domain/credit";
import { formatMoney, parseMoney } from "@/domain/money";
import type { InvoiceDocument } from "@/server/document";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { SelectField, TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { credit } from "../actions";
import styles from "./invoice.module.css";

/** Takes money off an invoice that went out: all that is left of it, or a part. */
export function CreditInvoice({ invoice }: { invoice: InvoiceDocument }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <Button look="text" onClick={() => setOpen(true)}>
        Credit this invoice
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Credit ${invoice.number}`}>
        <CreditForm invoice={invoice} />
      </Dialog>
    </div>
  );
}

function CreditForm({ invoice }: { invoice: InvoiceDocument }) {
  const [howMuch, setHowMuch] = useState<"all" | "part">("all");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const router = useRouter();
  const { run, busy, error } = useAction();
  const { number, to, currency, totalCents, creditedCents, balanceCents, taxBasisPoints } = invoice;
  const money = (cents: number) => formatMoney(cents, currency);

  const left = totalCents - creditedCents;
  const typed = howMuch === "part" ? parseMoney(amount) : null;
  const off = howMuch === "all" ? left : typed === null ? 0 : Math.min(left, typed + taxOn(typed, taxBasisPoints));
  const owed = balanceCents - off;

  return (
    <form
      className={styles.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        run(
          () => credit({ id: invoice.id, netCents: howMuch === "all" ? null : (typed ?? NaN), reason }),
          (id) => router.push(`/money/${id}` as Route),
        );
      }}
    >
      <SelectField
        label="How much"
        value={howMuch}
        onChange={(event) => setHowMuch(event.target.value as typeof howMuch)}
      >
        <option value="all">{creditedCents ? `The rest of it, ${money(left)}` : `All of it, ${money(left)}`}</option>
        <option value="part">Part of it</option>
      </SelectField>
      {howMuch === "part" ? (
        <TextField
          label={taxBasisPoints ? "Amount before tax" : "Amount"}
          inputMode="decimal"
          hint={taxBasisPoints && off ? `${money(off)} with ${taxBasisPoints / 100}% tax.` : undefined}
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          autoFocus
        />
      ) : null}
      <TextField
        label="What it is for"
        hint={`${to.name} reads this on the credit.`}
        maxLength={2000}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <p>
        {off ? `${outcome(to.name, owed, number, money)} ` : ""}
        The credit gets its own number and shows on {to.name}&apos;s page. It isn&apos;t emailed.
      </p>
      <Problem>{error}</Problem>
      <Button look="main" type="submit" disabled={busy}>
        Make the credit
      </Button>
    </form>
  );
}

function outcome(name: string, owed: number, number: string | null, money: (cents: number) => string): string {
  if (owed > 0) return `${name} then owes ${money(owed)} on ${number}.`;
  if (owed === 0) return `${name} then owes nothing on ${number}.`;
  return `${name} has paid more than that, so you then owe them ${money(-owed)}. No card is refunded by itself.`;
}
