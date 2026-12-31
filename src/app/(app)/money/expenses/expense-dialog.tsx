"use client";

import { useState } from "react";
import { formatMileRate, mileageAmount, parseMileRate, parseMiles } from "@/domain/mileage";
import { formatMoney } from "@/domain/money";
import type { QuickAddProject } from "@/domain/quick-add";
import type { ExpenseRow } from "@/server/expenses";
import type { WaitingReceipt } from "@/server/receipts";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { ProjectSelect } from "../../_time/project-select";
import { useAsked } from "../use-asked";
import { deleteExpense, saveExpense } from "./actions";
import styles from "./expenses.module.css";
import { ReceiptField } from "./receipt-field";

export type Choices = {
  projects: QuickAddProject[];
  today: string;
  currency: string;
  /** What the workspace pays for a mile. Null when nobody has set it. */
  mileRate: number | null;
};

/** The address /money/expenses?new=expense opens it too. */
export function AddExpense(choices: Choices) {
  const { open, show, close, about } = useAsked("expense");
  return (
    <>
      <Button look="main" onClick={show}>
        Add an expense
      </Button>
      <Dialog open={open} onClose={close} title="Add an expense">
        <ExpenseForm {...choices} projectId={about("project")} onDone={close} />
      </Dialog>
    </>
  );
}

/** An expense for a receipt that is here already, so only the rest has to be filled in. */
export function UseReceipt({ receipt, ...choices }: Choices & { receipt: WaitingReceipt }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button aria-label={`Make an expense from ${receipt.name}`} onClick={() => setOpen(true)}>
        Make an expense
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`An expense for ${receipt.name}`}>
        <ExpenseForm {...choices} receipt={receipt} onDone={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

/** The words of an expense that is on no invoice. Pressing them opens it. */
export function ChangeExpense({ expense, ...choices }: Choices & { expense: ExpenseRow }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={styles.open} onClick={() => setOpen(true)}>
        {expense.description}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Change this expense">
        <ExpenseForm {...choices} expense={expense} onDone={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

const asTyped = (cents: number) => (cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100));

/** An expense stays on its project after the project is archived, so that one is offered too. */
function withOwnProject(projects: QuickAddProject[], expense?: ExpenseRow): QuickAddProject[] {
  if (!expense || projects.some((project) => project.id === expense.projectId)) return projects;
  const { projectId: id, projectName: name, clientName } = expense;
  return [...projects, { id, name, clientId: "", clientName }];
}

const EMPTY = { day: "", amount: "", miles: "", mileRate: "", description: "", projectId: "", billable: true };

const fieldsOf = ({ day, amountCents, milesTenths, description, projectId, billable }: ExpenseRow): typeof EMPTY => ({
  day,
  amount: milesTenths ? "" : asTyped(amountCents),
  miles: milesTenths ? String(milesTenths / 10) : "",
  mileRate: "",
  description,
  projectId,
  billable,
});

type FormProps = Choices & { expense?: ExpenseRow; receipt?: WaitingReceipt; projectId?: string; onDone: () => void };

function ExpenseForm({ expense, receipt, projectId = "", projects, today, currency, mileRate, onDone }: FormProps) {
  const [driving, setDriving] = useState(Boolean(expense?.milesTenths));
  const [upload, setUpload] = useState<File | null>(null);
  const [fields, setFields] = useState(() =>
    expense
      ? fieldsOf(expense)
      : {
          ...EMPTY,
          day: receipt?.day ?? today,
          projectId: projects.some(({ id }) => id === projectId) ? projectId : "",
        },
  );
  const { run, busy, error } = useAction();
  const set = (change: Partial<typeof fields>) => setFields({ ...fields, ...change });
  // An expense keeps the rate it was driven at.
  const rate = expense?.mileRateTenths ?? mileRate;

  const save = () => {
    const { amount, miles, mileRate, ...rest } = fields;
    const cost = driving ? { miles, mileRate: rate ? undefined : mileRate } : { amount };
    const attached = { receipt: upload ?? undefined, receiptId: receipt?.id };
    run(() => saveExpense({ id: expense?.id ?? null, ...rest, ...cost, ...attached }), onDone);
  };

  return (
    <form
      className={styles.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <div className={styles.pair}>
        <TextField
          label="Day"
          type="date"
          required
          max={today}
          value={fields.day}
          onChange={(e) => set({ day: e.target.value })}
        />
        {driving ? (
          <TextField
            label="Miles"
            required
            inputMode="decimal"
            value={fields.miles}
            onChange={(e) => set({ miles: e.target.value })}
          />
        ) : (
          <TextField
            label="Amount"
            required
            inputMode="decimal"
            value={fields.amount}
            onChange={(e) => set({ amount: e.target.value })}
          />
        )}
      </div>
      {driving && !rate ? (
        <TextField
          label="Paid for each mile"
          required
          inputMode="decimal"
          placeholder="0.70"
          hint="An owner can set this once in Settings."
          value={fields.mileRate}
          onChange={(e) => set({ mileRate: e.target.value })}
        />
      ) : null}
      <div className={styles.switchCost}>
        {driving ? <span>{comesTo(fields.miles, rate ?? parseMileRate(fields.mileRate), currency)}</span> : null}
        <Button look="text" onClick={() => setDriving(!driving)}>
          {driving ? "Enter an amount instead" : "Count miles instead"}
        </Button>
      </div>
      <TextField
        label="What it was for"
        required
        maxLength={500}
        hint="Your client reads this on the invoice."
        value={fields.description}
        onChange={(e) => set({ description: e.target.value })}
      />
      <ProjectSelect
        projects={withOwnProject(projects, expense)}
        value={fields.projectId}
        onChange={(projectId) => set({ projectId })}
      />
      <label className={styles.bill}>
        <input type="checkbox" checked={fields.billable} onChange={(e) => set({ billable: e.target.checked })} />
        Bill the client for this
      </label>
      {expense || receipt ? null : <ReceiptField onChoose={setUpload} />}
      <Problem>{error}</Problem>
      <div className={styles.actions}>
        <Button look="main" type="submit" disabled={busy}>
          {expense ? "Save expense" : "Add expense"}
        </Button>
        {expense ? <DeleteButtons busy={busy} onDelete={() => run(() => deleteExpense(expense.id), onDone)} /> : null}
      </div>
    </form>
  );
}

/** "$8.68 at $0.70 a mile", as soon as there is enough to say so. */
function comesTo(typed: string, rate: number | null, currency: string): string {
  if (!rate) return "";
  const miles = parseMiles(typed);
  const each = `${formatMileRate(rate, currency)} a mile`;
  return miles ? `${formatMoney(mileageAmount(miles, rate), currency)} at ${each}` : `At ${each}`;
}

function DeleteButtons({ busy, onDelete }: { busy: boolean; onDelete: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button look="text" disabled={busy} onClick={() => setAsking(true)}>
        Delete expense
      </Button>
    );
  }
  return (
    <>
      <Button disabled={busy} onClick={onDelete}>
        Delete it for good
      </Button>
      <Button look="text" disabled={busy} onClick={() => setAsking(false)}>
        Keep it
      </Button>
    </>
  );
}
