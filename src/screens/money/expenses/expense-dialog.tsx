import { useState } from "react";
import type { ExpenseRow } from "@/data/expenses";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { DeleteButton } from "../../clients/delete-button";
import parts from "../../clients/parts.module.css";
import {
  blank,
  costsOf,
  everyone,
  fieldsOf,
  typedExpense,
  termsOf,
  worth,
  type Choices,
  type Fields,
} from "./expense-fields";
import { AsADrive, CategoryField, CostField, PaidBack, WhoField } from "./expense-parts";
import { keepExpense, removeExpense } from "./expenses-actions";
import { ReceiptField } from "./receipt";

type Props = Choices & { open: boolean; onClose: () => void; expense?: ExpenseRow };

/** Adds an expense, or changes `expense` when one is given. */
export function ExpenseDialog({ open, onClose, ...form }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title={form.expense ? "Change this expense" : "Add an expense"}>
      <ExpenseForm {...form} onDone={onClose} />
    </Dialog>
  );
}

function ExpenseForm({ expense, onDone, ...choices }: Choices & { expense?: ExpenseRow; onDone: () => void }) {
  const [receipt, setReceipt] = useState<File | null>(null);
  const [fields, setFields] = useState(() => (expense ? fieldsOf(expense, choices) : blank(choices)));
  const { run, busy, error } = useAction();
  const set = (change: Partial<Fields>) => setFields({ ...fields, ...change });
  const people = everyone(choices, expense);
  const who = people.find(({ value }) => value === fields.who);
  const terms = termsOf(fields, choices, expense);
  const costs = costsOf(fields, terms);

  return (
    <form
      className={parts.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        run(() => keepExpense({ id: expense?.id ?? null, ...typedExpense(fields, terms, who) }, receipt), onDone);
      }}
    >
      <div className={parts.pair}>
        <TextField
          label="Day"
          type="date"
          required
          max={choices.today}
          value={fields.day}
          onChange={(event) => set({ day: event.target.value })}
        />
        <CostField unit={terms.unit} fields={fields} set={set} />
      </div>
      <AsADrive terms={terms} says={worth(costs, terms, choices.currency)} fields={fields} set={set} />
      <TextField
        label="What it was for"
        required
        maxLength={500}
        hint={who && fields.billable ? `${who.clientName} reads this on the invoice.` : undefined}
        value={fields.description}
        onChange={(event) => set({ description: event.target.value })}
      />
      <CategoryField fields={fields} set={set} />
      <WhoField people={people} fields={fields} set={set} />
      {who ? (
        <PaidBack name={who.clientName} fields={fields} set={set} costs={costs} currency={choices.currency} />
      ) : null}
      {expense ? null : <ReceiptField onChoose={setReceipt} />}
      <Problem>{error}</Problem>
      <div className={parts.ends}>
        <Button look="main" type="submit" disabled={busy}>
          {expense ? "Save expense" : "Add expense"}
        </Button>
        {expense ? <DeleteExpense id={expense.id} onDone={onDone} /> : null}
      </div>
    </form>
  );
}

function DeleteExpense({ id, onDone }: { id: string; onDone: () => void }) {
  return (
    <DeleteButton
      what="this expense"
      warning="Its receipt goes too. It can't be brought back."
      work={() => removeExpense(id)}
      onDone={onDone}
    />
  );
}
