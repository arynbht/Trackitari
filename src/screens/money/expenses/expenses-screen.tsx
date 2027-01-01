import { useCallback, useState } from "react";
import type { Tx } from "@/data/db";
import type { ExpenseRow } from "@/data/expenses";
import type { Me } from "@/data/me";
import { byCategory, CATEGORIES, spanName, yearPicture, type Span } from "@/domain/expense";
import { formatMoney } from "@/domain/money";
import { useLoad } from "@/ui/app";
import { Button } from "@/ui/button";
import { Link } from "@/ui/link";
import { Empty, Problem } from "@/ui/notice";
import { PageTop } from "@/ui/page-top";
import { go } from "@/ui/route";
import { Unread } from "@/ui/unread";
import { useAction } from "@/ui/use-action";
import { MoneyLinks } from "../money-links";
import { ExpenseDialog } from "./expense-dialog";
import { ExpenseMonths } from "./expense-rows";
import { downloadExpenses, loadExpenses } from "./expenses-actions";
import styles from "./expenses.module.css";
import { YearPicture } from "./year-picture";

const addressOf = ({ month, year }: Span) => `/money/expenses?when=${month ?? year}`;

export function ExpensesScreen({ params }: { params: URLSearchParams }) {
  const when = params.get("when");
  const { data, problem } = useLoad(
    useCallback((tx: Tx, me: Me, now: Date) => loadExpenses(tx, me, now, when), [when]),
  );
  if (!data) return <Unread here="/money" problem={problem} />;
  const { span, year, firstYear, ...choices } = data;
  const { today, currency } = choices;
  const shown = year.filter(({ day }) => day >= span.from && day <= span.to);
  const add = (
    <Button look="main" onClick={() => go(`${addressOf(span)}&new=expense`)}>
      Add an expense
    </Button>
  );
  return (
    <main>
      <PageTop
        here="/money"
        {...headline(shown, span, currency, firstYear === null)}
        action={
          <div className={styles.aside}>
            <MoneyLinks here="/money/expenses" />
            {firstYear === null ? null : <Years span={span} first={firstYear} today={today} />}
          </div>
        }
      >
        {year.length ? (
          <YearPicture months={yearPicture(year, span.year)} chosen={span.month} today={today} currency={currency} />
        ) : null}
      </PageTop>
      <Problem>{problem}</Problem>
      {shown.length ? (
        <div className={styles.two}>
          <div className={styles.list}>
            <div className={styles.add}>{add}</div>
            <ExpenseMonths expenses={shown} choices={choices} />
          </div>
          <aside className={styles.side}>
            <ByCategory expenses={shown} currency={currency} />
            <SaveCsv span={span} />
          </aside>
        </div>
      ) : (
        <div className={styles.list}>
          <Empty action={add}>
            {firstYear === null
              ? "Write down what you spend. What a client pays back goes on their next invoice."
              : `There are no expenses in ${spanName(span)}.`}
          </Empty>
        </div>
      )}
      <ExpenseDialog {...choices} open={params.get("new") === "expense"} onClose={() => go(addressOf(span))} />
    </main>
  );
}

/** What was spent, and what of it is still to go on an invoice. */
function headline(shown: ExpenseRow[], span: Span, currency: string, never: boolean) {
  if (never) return { title: "No expenses written down yet." };
  const when = spanName(span);
  if (!shown.length) return { title: `Nothing spent in ${when}.` };
  const spent = shown.reduce((sum, { amountCents }) => sum + amountCents, 0);
  const waiting = shown
    .filter(({ billable, invoice }) => billable && !invoice?.printedNumber)
    .reduce((sum, { chargeCents }) => sum + chargeCents, 0);
  return {
    title: `${formatMoney(spent, currency)} spent in ${when}.`,
    attention: waiting ? `${formatMoney(waiting, currency)} is still to bill.` : null,
  };
}

function Years({ span: { year, month }, first, today }: { span: Span; first: number; today: string }) {
  const thisYear = Number(today.slice(0, 4));
  if (!month && year <= first && year >= thisYear) return null;
  const link = (to: number, says: string) => <Link href={`/money/expenses?when=${to}`}>{says}</Link>;
  return (
    <nav className={styles.years} aria-label="Years">
      {year > first ? link(year - 1, String(year - 1)) : null}
      {month ? link(year, `All of ${year}`) : <span>{year}</span>}
      {year < thisYear ? link(year + 1, String(year + 1)) : null}
    </nav>
  );
}

function ByCategory({ expenses, currency }: { expenses: ExpenseRow[]; currency: string }) {
  const rows = byCategory(expenses);
  const most = Math.max(1, ...rows.map(({ cents }) => cents));
  return (
    <section>
      <h2>By category</h2>
      <ul className={styles.categories}>
        {rows.map(({ category, cents }) => (
          <li key={category}>
            <span>{CATEGORIES[category]}</span>
            <b>{formatMoney(cents, currency)}</b>
            <i style={{ width: `${(cents / most) * 100}%` }} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function SaveCsv({ span }: { span: Span }) {
  const [savedTo, setSavedTo] = useState<string | null>(null);
  const { run, busy, error } = useAction();
  return (
    <section className={styles.csv}>
      <h2>For your taxes</h2>
      <p>Every expense of {spanName(span)}, in a file a spreadsheet can open.</p>
      <Button
        disabled={busy}
        onClick={() => {
          setSavedTo(null);
          run(() => downloadExpenses(span), setSavedTo);
        }}
      >
        Save as CSV
      </Button>
      <p role="status">{savedTo ? `Saved to ${savedTo}` : null}</p>
      <Problem>{error}</Problem>
    </section>
  );
}
