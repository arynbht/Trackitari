"use client";

import { useState } from "react";
import type { QuickAddProject } from "@/domain/quick-add";
import type { ExpenseRow } from "@/server/expenses";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { ProjectSelect } from "../../_time/project-select";
import { deleteExpense, saveExpense } from "./actions";
import styles from "./expenses.module.css";

type Choices = { projects: QuickAddProject[]; today: string };

export function AddExpense({ projects, today }: Choices) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button look="main" onClick={() => setOpen(true)}>
        Add an expense
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Add an expense">
        <ExpenseForm projects={projects} today={today} onDone={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

/** The words of an expense that is on no invoice. Pressing them opens it. */
export function ChangeExpense({ expense, projects, today }: Choices & { expense: ExpenseRow }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={styles.open} onClick={() => setOpen(true)}>
        {expense.description}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Change this expense">
        <ExpenseForm expense={expense} projects={projects} today={today} onDone={() => setOpen(false)} />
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

function ExpenseForm({ expense, projects, today, onDone }: Choices & { expense?: ExpenseRow; onDone: () => void }) {
  const [fields, setFields] = useState(() => ({
    day: expense?.day ?? today,
    amount: expense ? asTyped(expense.amountCents) : "",
    description: expense?.description ?? "",
    projectId: expense?.projectId ?? "",
    billable: expense?.billable ?? true,
  }));
  const { run, busy, error } = useAction();
  const set = (change: Partial<typeof fields>) => setFields({ ...fields, ...change });

  return (
    <form
      className={styles.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        run(() => saveExpense({ id: expense?.id ?? null, ...fields }), onDone);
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
        <TextField
          label="Amount"
          required
          inputMode="decimal"
          value={fields.amount}
          onChange={(e) => set({ amount: e.target.value })}
        />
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
