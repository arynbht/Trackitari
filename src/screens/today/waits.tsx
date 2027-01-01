import type { ReactNode } from "react";
import type { ToRemind, Waiting } from "@/data/reminders";
import { formatMoney } from "@/domain/money";
import { formatDate } from "@/domain/time";
import { Button } from "@/ui/button";
import { Link } from "@/ui/link";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { wasOff, writeReminder } from "../money/reminder-actions";
import { monthEndWords, owesWords, writeLabel } from "../money/reminder-words";
import styles from "./waits.module.css";

/** More than this and the day itself is pushed off the screen. Money has them all. */
const MOST = 3;

type Props = { waiting: Waiting; today: string; currency: string };

/** What is worth doing today besides the work, one line each. */
export function Waits({ waiting: { noTimeOn, drafts, invoices, monthEnd }, today, currency }: Props) {
  const rows: ReactNode[] = [
    noTimeOn ? <NoTime key="no-time" day={noTimeOn} /> : null,
    ...drafts.map((draft) => (
      <Row
        key={draft.id}
        says={`A repeating bill is on the draft for ${draft.clientName}, ${formatMoney(draft.totalCents, draft.currency)} in all.`}
      >
        <Link href={`/money/${draft.id}`}>Look at the draft</Link>
      </Row>
    )),
    ...invoices
      .filter((invoice) => invoice.next.ready)
      .map((invoice) => <Remind key={invoice.id} invoice={invoice} today={today} />),
    monthEnd ? (
      <Row key="month-end" says={monthEndWords(monthEnd, currency)}>
        <Link href="/money">Bill them</Link>
      </Row>
    ) : null,
  ].filter(Boolean);
  if (!rows.length) return null;
  return (
    <section className={styles.waits} aria-label="Worth a look">
      <ul>{rows.slice(0, MOST)}</ul>
      {rows.length > MOST ? <Link href="/money">See {rows.length - MOST} more on Money</Link> : null}
    </section>
  );
}

function Row({ says, error, children }: { says: string; error?: string | null; children: ReactNode }) {
  return (
    <li>
      <p>{says}</p>
      <div>{children}</div>
      <Problem>{error}</Problem>
    </li>
  );
}

function NoTime({ day }: { day: string }) {
  const { run, busy, error } = useAction();
  return (
    <Row says={`No time is logged on ${formatDate(day, "long")}.`} error={error}>
      <Link href={`/today?day=${day}`}>Add it</Link>
      <Button look="text" disabled={busy} onClick={() => run(() => wasOff(day))}>
        I was off
      </Button>
    </Row>
  );
}

function Remind({ invoice, today }: { invoice: ToRemind; today: string }) {
  const { run, busy, error } = useAction();
  return (
    <Row says={owesWords(invoice, today)} error={error}>
      <Button look="text" disabled={busy} onClick={() => run(() => writeReminder(invoice, today))}>
        {writeLabel(invoice)}
      </Button>
    </Row>
  );
}
