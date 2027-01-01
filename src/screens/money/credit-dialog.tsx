import { useState } from "react";
import type { InvoiceSheet } from "@/data/invoice-sheet";
import { taxOn } from "@/domain/credit";
import { formatMoney, parseMoney } from "@/domain/money";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { SelectField, TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { PartActs, PartForm, wide } from "@/ui/part";
import { go } from "@/ui/route";
import { useAction } from "@/ui/use-action";
import { makeCredit } from "./credit-actions";
import s from "./invoice-sheet.module.css";

type Props = { sheet: InvoiceSheet; open: boolean; onClose: () => void };

/** What no credit has taken off yet, with tax. */
export const leftToCredit = ({ totalCents, credits }: InvoiceSheet): number =>
  totalCents - credits.reduce((sum, credit) => sum + credit.totalCents, 0);

/** Takes money off an invoice that was sent: all that is left of it, or a part. */
export function CreditDialog({ sheet, open, onClose }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title={`Credit invoice ${sheet.printedNumber}`}>
      <CreditForm sheet={sheet} />
    </Dialog>
  );
}

function CreditForm({ sheet }: { sheet: InvoiceSheet }) {
  const [howMuch, setHowMuch] = useState<"all" | "part">("all");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const { run, busy, error } = useAction();
  const { id, to, currency, credits, balanceCents, taxBasisPoints } = sheet;
  const money = (cents: number) => formatMoney(cents, currency);
  const all = howMuch === "all";

  const left = leftToCredit(sheet);
  const typed = parseMoney(amount) ?? 0;
  const off = all ? left : Math.min(left, typed + taxOn(typed, taxBasisPoints));

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        run(
          () => makeCredit({ invoiceId: id, netCents: all ? null : amount, reason }),
          (creditId) => go(`/money/credits/${creditId}`),
        );
      }}
    >
      <PartForm>
        <SelectField
          label="How much"
          className={all ? wide : ""}
          value={howMuch}
          onChange={(event) => setHowMuch(event.target.value as typeof howMuch)}
        >
          <option value="all">{credits.length ? `The rest of it, ${money(left)}` : `All of it, ${money(left)}`}</option>
          <option value="part">Part of it</option>
        </SelectField>
        {all ? null : (
          <TextField
            label={taxBasisPoints ? "Amount before tax" : "Amount to take off"}
            inputMode="decimal"
            hint={taxBasisPoints && off ? `${money(off)} with the tax.` : undefined}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        )}
        <TextField
          label="What it is for"
          className={wide}
          hint={`${to.name} reads this on the credit.`}
          maxLength={2000}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </PartForm>
      <p className={s.after}>
        {off ? `${outcome(to.name, balanceCents - off, money)} ` : ""}
        The credit gets the next number, and a PDF of its own.
        {all
          ? " Its hours and expenses stay billed: to bill them again, cancel the invoice instead, while nothing has been paid on it."
          : null}
      </p>
      <Problem>{error}</Problem>
      <PartActs>
        <Button look="main" type="submit" disabled={busy}>
          Make the credit
        </Button>
      </PartActs>
    </form>
  );
}

function outcome(name: string, owed: number, money: (cents: number) => string): string {
  if (owed > 0) return `${name} then owes ${money(owed)} on this invoice.`;
  if (owed === 0) return `${name} then owes nothing on this invoice.`;
  return `${name} has already paid for that, so you then owe them ${money(-owed)}.`;
}
