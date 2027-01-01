import { useState } from "react";
import type { ExpenseRow } from "@/data/expenses";
import { formatDistance } from "@/domain/drive";
import { byMonth, CATEGORIES, longMonth } from "@/domain/expense";
import { formatMoney } from "@/domain/money";
import { formatDate } from "@/domain/time";
import { Link } from "@/ui/link";
import { ExpenseDialog } from "./expense-dialog";
import type { Choices } from "./expense-fields";
import styles from "./expenses.module.css";
import { ReceiptCell } from "./receipt";

/** What was spent, month by month, in the order it is given. */
export function ExpenseMonths({ expenses, choices }: { expenses: ExpenseRow[]; choices: Choices }) {
  return byMonth(expenses).map(({ month, cents, spent }) => (
    <section key={month} className={styles.month}>
      <h2>
        <span>{longMonth(month)}</span>
        <span>{formatMoney(cents, choices.currency)}</span>
      </h2>
      <ul>
        {spent.map((expense) => (
          <Row key={expense.id} expense={expense} choices={choices} />
        ))}
      </ul>
    </section>
  ));
}

function Row({ expense, choices }: { expense: ExpenseRow; choices: Choices }) {
  const { client, project, drive, invoice } = expense;
  const kind = drive ? formatDistance(drive.tenths, drive.unit) : CATEGORIES[expense.category];
  return (
    <li className={styles.row}>
      <i style={{ background: client ? `var(--${client.color})` : "var(--edge)" }} />
      <span className={styles.day}>{formatDate(expense.day)}</span>
      <div className={styles.words}>
        {invoice?.printedNumber ? <b>{expense.description}</b> : <ChangeExpense expense={expense} choices={choices} />}
        <small>{[kind, client?.name, project?.name].filter(Boolean).join(", ")}</small>
      </div>
      <span className={styles.standing}>
        <Standing expense={expense} currency={choices.currency} />
      </span>
      <ReceiptCell expense={expense} />
      <b className={styles.amount}>{formatMoney(expense.amountCents, choices.currency)}</b>
    </li>
  );
}

/** The words of an expense that has no numbered invoice yet. Pressing them opens it. */
function ChangeExpense({ expense, choices }: { expense: ExpenseRow; choices: Choices }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={styles.open} onClick={() => setOpen(true)}>
        {expense.description}
      </button>
      <ExpenseDialog {...choices} open={open} onClose={() => setOpen(false)} expense={expense} />
    </>
  );
}

/** Where the client's part of it stands. A cost of the person's own says nothing. */
function Standing({ expense, currency }: { expense: ExpenseRow; currency: string }) {
  const { invoice, billable, client, chargeCents, markupBasisPoints } = expense;
  if (!client) return null;
  if (!billable) return "You pay";
  return (
    <>
      {invoice ? (
        <Link href={`/money/${invoice.id}`}>
          {invoice.printedNumber ? `On ${invoice.printedNumber}` : "On a draft"}
        </Link>
      ) : (
        "Not billed"
      )}
      {markupBasisPoints ? <small>Charged {formatMoney(chargeCents, currency)}</small> : null}
    </>
  );
}
