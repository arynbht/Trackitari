import { useState } from "react";
import type { InvoiceSheet } from "@/data/invoice-sheet";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { PartActs, PartForm } from "@/ui/part";
import { useAction } from "@/ui/use-action";
import { typedAmount } from "../clients/project-dialog";
import { savePayment } from "./invoice-actions";

type Props = { sheet: InvoiceSheet; today: string; open: boolean; onClose: () => void };

export function PaymentDialog({ open, onClose, ...form }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title="Mark it paid">
      <PaymentForm {...form} onDone={onClose} />
    </Dialog>
  );
}

type FormProps = { sheet: InvoiceSheet; today: string; onDone: () => void };

function PaymentForm({ sheet, today, onDone }: FormProps) {
  const [receivedOn, setReceivedOn] = useState(today);
  const [amountCents, setAmount] = useState(typedAmount(sheet.balanceCents));
  const { run, busy, error } = useAction();
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        run(() => savePayment({ id: sheet.id, receivedOn, amountCents }), onDone);
      }}
    >
      <PartForm>
        <TextField
          label="Day it arrived"
          type="date"
          max={today}
          value={receivedOn}
          onChange={(event) => setReceivedOn(event.target.value)}
        />
        <TextField
          label="Amount"
          inputMode="decimal"
          value={amountCents}
          onChange={(event) => setAmount(event.target.value)}
        />
      </PartForm>
      <Problem>{error}</Problem>
      <PartActs>
        <Button type="submit" look="main" disabled={busy}>
          Save payment
        </Button>
      </PartActs>
    </form>
  );
}
