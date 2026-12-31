import Link from "next/link";
import { formatMoney } from "@/domain/money";
import type { QuickAddProject } from "@/domain/quick-add";
import { formatDate } from "@/domain/time";
import type { ExpenseRow } from "@/server/expenses";
import { Empty } from "@/ui/notice";
import { formatMiles } from "@/domain/mileage";
import type { WaitingReceipt } from "@/server/receipts";
import { AddExpense, ChangeExpense, type Choices } from "./expense-dialog";
import styles from "./expenses.module.css";
import { ReceiptCell } from "./receipt-field";
import { WaitingReceipts } from "./waiting-receipts";

/** The page's one sentence: what has been spent that no invoice asks for yet. */
export function headline(expenses: ExpenseRow[], currency: string): string {
  if (!expenses.length) return "No expenses written down yet.";
  const waiting = totalOf(expenses.filter((expense) => expense.billable && !expense.invoice));
  return waiting
    ? `${formatMoney(waiting, currency)} spent and not billed.`
    : "Every expense you can bill is on an invoice.";
}

const totalOf = (expenses: ExpenseRow[]) => expenses.reduce((sum, expense) => sum + expense.amountCents, 0);

type Props = {
  expenses: ExpenseRow[];
  projects: QuickAddProject[];
  currency: string;
  today: string;
  mileRate?: number | null;
  waiting?: WaitingReceipt[];
};

export function ExpenseList({ expenses, waiting = [], projects, currency, today, mileRate = null }: Props) {
  const choices: Choices = { projects, currency, today, mileRate };
  const add = <AddExpense {...choices} />;
  const receipts = waiting.length ? <WaitingReceipts {...choices} receipts={waiting} /> : null;
  if (!expenses.length) {
    return (
      <section className={styles.list}>
        {receipts}
        <Empty action={add}>Write down what you spend for a client, so it gets billed.</Empty>
      </section>
    );
  }
  return (
    <section className={styles.list}>
      <div className={styles.add}>{add}</div>
      {receipts}
      {byMonth(expenses).map(([month, spent]) => (
        <section key={month} className={styles.month}>
          <h2>
            <span>{monthName(month)}</span>
            <span>{formatMoney(totalOf(spent), currency)}</span>
          </h2>
          <ul>
            {spent.map((expense) => (
              <Row key={expense.id} expense={expense} {...choices} />
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}

/** Keeps the order it is given, so the newest month comes first. */
function byMonth(expenses: ExpenseRow[]) {
  const months = new Map<string, ExpenseRow[]>();
  for (const expense of expenses) {
    const month = expense.day.slice(0, 7);
    months.set(month, [...(months.get(month) ?? []), expense]);
  }
  return [...months];
}

const monthName = (month: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" }).format(
    new Date(`${month}-01T00:00:00Z`),
  );

function Row({ expense, ...choices }: Choices & { expense: ExpenseRow }) {
  return (
    <li className={styles.row}>
      <i style={{ background: `var(--${expense.color})` }} />
      <span className={styles.day}>{formatDate(expense.day)}</span>
      <span className={styles.words}>
        {expense.invoice ? expense.description : <ChangeExpense {...choices} expense={expense} />}
        {expense.milesTenths ? <small>{formatMiles(expense.milesTenths)}</small> : null}
      </span>
      <span className={styles.project}>
        {expense.clientName}, {expense.projectName}
      </span>
      <span className={styles.standing}>
        <Standing expense={expense} />
      </span>
      <ReceiptCell expense={expense} />
      <b>{formatMoney(expense.amountCents, choices.currency)}</b>
    </li>
  );
}

function Standing({ expense: { invoice, billable } }: { expense: ExpenseRow }) {
  if (!invoice) return billable ? "Not billed" : "Not billable";
  return <Link href={`/money/${invoice.id}`}>{invoice.number ? `On ${invoice.number}` : "On a draft"}</Link>;
}
