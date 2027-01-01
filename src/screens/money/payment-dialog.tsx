import { useState } from "react";
import type { InvoiceSheet } from "@/data/invoice-sheet";
import type { Result } from "@/data/refusal";
import { PAID_BY, PAID_BY_NAMES, type PaidBy } from "@/domain/paid-by";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { SelectField, TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { PartActs, PartForm, wide } from "@/ui/part";
import { useAction } from "@/ui/use-action";
import { typedAmount } from "../clients/project-dialog";
import { saveGivenBack, savePayment } from "./invoice-actions";

type Props = { sheet: InvoiceSheet; today: string; open: boolean; onClose: () => void };
type Typed = { on: string; amountCents: string; method: PaidBy; note: string };
type Words = {
  day: string;
  how: string;
  note: string;
  button: string;
  save: (typed: Typed & { id: string }) => Promise<Result<unknown>>;
};

const CAME: Words = {
  day: "Day it arrived",
  how: "How it came",
  note: "Printed on the invoice, such as the number of the check.",
  button: "Save payment",
  save: savePayment,
};

const WENT: Words = {
  day: "Day you sent it",
  how: "How you sent it",
  note: "Printed on the invoice.",
  button: "Save",
  save: saveGivenBack,
};

export function PaymentDialog({ open, onClose, ...form }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title="Mark it paid">
      <MoneyForm {...form} cents={form.sheet.balanceCents} words={CAME} onDone={onClose} />
    </Dialog>
  );
}

/** For a client who has paid more than they owe. The person sends it from their own bank first. */
export function GiveBackDialog({ open, onClose, ...form }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title="Write down money given back">
      <MoneyForm {...form} cents={-form.sheet.balanceCents} words={WENT} onDone={onClose} />
    </Dialog>
  );
}

type FormProps = { sheet: InvoiceSheet; today: string; cents: number; words: Words; onDone: () => void };

function MoneyForm({ sheet, today, cents, words, onDone }: FormProps) {
  const [typed, setTyped] = useState<Typed>({ on: today, amountCents: typedAmount(cents), method: "bank", note: "" });
  const { run, busy, error } = useAction();
  const field = (name: "on" | "amountCents" | "note") => ({
    value: typed[name],
    onChange: (event: { target: { value: string } }) => setTyped({ ...typed, [name]: event.target.value }),
  });
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        run(() => words.save({ id: sheet.id, ...typed }), onDone);
      }}
    >
      <PartForm>
        <TextField label={words.day} type="date" max={today} {...field("on")} />
        <TextField label="Amount" inputMode="decimal" {...field("amountCents")} />
        <SelectField
          label={words.how}
          className={wide}
          value={typed.method}
          onChange={(event) => setTyped({ ...typed, method: event.target.value as PaidBy })}
        >
          {PAID_BY.map((method) => (
            <option key={method} value={method}>
              {PAID_BY_NAMES[method]}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Note, if you want one"
          className={wide}
          hint={words.note}
          maxLength={500}
          {...field("note")}
        />
      </PartForm>
      <Problem>{error}</Problem>
      <PartActs>
        <Button type="submit" look="main" disabled={busy}>
          {words.button}
        </Button>
      </PartActs>
    </form>
  );
}
