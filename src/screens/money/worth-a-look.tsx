import type { Tx } from "@/data/db";
import type { Me } from "@/data/me";
import { whatWaits, type ToRemind } from "@/data/reminders";
import { formatMoney } from "@/domain/money";
import { localDate } from "@/domain/time";
import { useLoad } from "@/ui/app";
import { Button } from "@/ui/button";
import { Link } from "@/ui/link";
import { Problem } from "@/ui/notice";
import { Part, PartRow, PartRows } from "@/ui/part";
import { useAction } from "@/ui/use-action";
import s from "./money.module.css";
import { writeReminder } from "./reminder-actions";
import { dueWords, lastWritten, monthEndWords, writeLabel } from "./reminder-words";

const load = async (tx: Tx, me: Me, now: Date) => ({
  ...(await whatWaits(tx, me, now)),
  today: localDate(now, me.timezone),
  currency: me.currency,
});

/** What is worth a look now. With nothing waiting it isn't there. */
export function WorthALook() {
  const { data, problem } = useLoad(load);
  if (!data) return <Problem>{problem}</Problem>;
  const { drafts, invoices, monthEnd, today, currency } = data;
  if (drafts.length + invoices.length === 0 && !monthEnd) return null;
  return (
    <Part title="Worth a look" why="Nothing is sent by itself.">
      <PartRows>
        {drafts.map((draft) => (
          <PartRow
            key={draft.id}
            name={draft.clientName}
            says={`A repeating bill is on their draft, ${formatMoney(draft.totalCents, draft.currency)} in all.`}
          >
            <Link
              href={`/money/${draft.id}`}
              className={s.next}
              aria-label={`Look at the draft for ${draft.clientName}`}
            >
              Look at the draft
            </Link>
          </PartRow>
        ))}
        {invoices.map((invoice) => (
          <Reminder key={invoice.id} invoice={invoice} today={today} />
        ))}
        {monthEnd ? <PartRow name="The end of the month" says={monthEndWords(monthEnd, currency)} /> : null}
      </PartRows>
    </Part>
  );
}

function Reminder({ invoice, today }: { invoice: ToRemind; today: string }) {
  const { run, busy, error } = useAction();
  const { printedNumber, clientName, balanceCents, currency, dueDate } = invoice;
  return (
    <PartRow
      name={clientName}
      says={`${formatMoney(balanceCents, currency)} on invoice ${printedNumber}, ${dueWords(dueDate, today)}.`}
      more={error ?? lastWritten(invoice)}
    >
      <Button
        disabled={busy}
        aria-label={`${writeLabel(invoice)} to ${clientName}`}
        onClick={() => run(() => writeReminder(invoice, today))}
      >
        {writeLabel(invoice)}
      </Button>
    </PartRow>
  );
}
