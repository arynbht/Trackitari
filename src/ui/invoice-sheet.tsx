import type { ReactNode } from "react";
import { formatMoney } from "@/domain/money";
import { daysBetween, formatDate, formatMinutes } from "@/domain/time";
import type { InvoiceDocument } from "@/server/document";
import styles from "./invoice-sheet.module.css";

type Line = InvoiceDocument["lines"][number];

type Props = {
  invoice: InvoiceDocument;
  /** The client's colour, for the picture of the days worked. */
  color?: string;
  /** What can be done to a line. Only a draft has anything. */
  lineAction?: (line: Line) => ReactNode;
  children?: ReactNode;
};

const titleOf = ({ kind, number }: InvoiceDocument) =>
  number ? `${kind === "credit" ? "Credit" : "Invoice"} ${number}` : "Draft invoice";

/** An invoice or a credit as it reads on paper, for the app and for the client's own page. */
export function InvoiceSheet({ invoice, color = "deep", lineAction, children }: Props) {
  const money = (cents: number) => formatMoney(cents, invoice.currency);
  const credit = invoice.kind === "credit";
  return (
    <article className={styles.sheet} data-look="light" aria-label={titleOf(invoice)}>
      <header className={styles.head}>
        <address>
          <b>{invoice.from.name}</b>
          {invoice.from.address}
        </address>
        <address>
          <b>For {invoice.to.name}</b>
          {invoice.to.address}
        </address>
        <dl>
          <Fact name={credit ? "Credit" : "Invoice"}>{invoice.number ?? "None until it's sent"}</Fact>
          <Fact name="Dated">{invoice.number ? formatDate(invoice.issueDate, "full") : "The day it's sent"}</Fact>
          {credit ? (
            <Fact name="For invoice">{invoice.creditFor?.number}</Fact>
          ) : (
            <Fact name="Due">
              {invoice.number
                ? formatDate(invoice.dueDate, "full")
                : terms(daysBetween(invoice.issueDate, invoice.dueDate))}
            </Fact>
          )}
        </dl>
      </header>
      <DaysWorked lines={invoice.lines} color={color} />
      {[...groups(invoice.lines)].map(([heading, lines]) => (
        <section key={heading} className={styles.group}>
          <h3>
            <span>{heading || (credit ? "Taken off" : "Also")}</span>
            <span>{money(lines.reduce((sum, l) => sum + l.amountCents, 0))}</span>
          </h3>
          <ul>
            {lines.map((line) => (
              <li key={line.id}>
                <span className={styles.day}>{line.workDate ? formatDate(line.workDate) : ""}</span>
                <span className={styles.what}>{line.description || "Work"}</span>
                <span className={styles.hours}>
                  {line.minutes ? `${formatMinutes(line.minutes)} at ${money(line.rateCents ?? 0)}` : ""}
                </span>
                <span className={styles.amount}>{money(line.amountCents)}</span>
                {lineAction ? <span className={styles.act}>{lineAction(line)}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {children}
      <Totals invoice={invoice} money={money} />
      {invoice.note ? <p className={styles.words}>{invoice.note}</p> : null}
      {invoice.footer ? <p className={styles.words}>{invoice.footer}</p> : null}
    </article>
  );
}

const terms = (days: number) => (days ? `${days} days after that` : "That same day");

const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <div>
    <dt>{name}</dt>
    <dd>{children}</dd>
  </div>
);

function groups(lines: Line[]): Map<string, Line[]> {
  const found = new Map<string, Line[]>();
  for (const line of lines) found.set(line.heading, [...(found.get(line.heading) ?? []), line]);
  return found;
}

/** The hours on each day worked: a bar a day. It answers "when was this done?" before anyone asks. */
function DaysWorked({ lines, color }: { lines: Line[]; color: string }) {
  const byDay = new Map<string, number>();
  for (const { workDate, minutes } of lines) {
    if (workDate && minutes) byDay.set(workDate, (byDay.get(workDate) ?? 0) + minutes);
  }
  const days = [...byDay].sort(([a], [b]) => (a < b ? -1 : 1));
  if (days.length < 3) return null;
  const most = Math.max(...days.map(([, minutes]) => minutes));
  const total = days.reduce((sum, [, minutes]) => sum + minutes, 0);
  return (
    <figure className={styles.days}>
      <figcaption>
        {formatMinutes(total)} over {days.length} days
      </figcaption>
      <ol>
        {days.map(([date, minutes]) => (
          <li key={date}>
            <i style={{ height: `${(minutes / most) * 100}%`, background: `var(--${color})` }} />
            <span>{formatDate(date)}</span>
            <b>{formatMinutes(minutes)}</b>
          </li>
        ))}
      </ol>
    </figure>
  );
}

function Totals({ invoice, money }: { invoice: InvoiceDocument; money: (cents: number) => string }) {
  const plain = !invoice.discountCents && !invoice.taxCents;
  const moved = invoice.payments.length + invoice.credits.length > 0;
  return (
    <dl className={styles.totals}>
      {plain ? null : <Fact name="Subtotal">{money(invoice.subtotalCents)}</Fact>}
      {invoice.discountCents ? <Fact name="Discount">{money(-invoice.discountCents)}</Fact> : null}
      {invoice.taxCents ? <Fact name={`Tax, ${invoice.taxBasisPoints / 100}%`}>{money(invoice.taxCents)}</Fact> : null}
      <div className={moved ? undefined : styles.last}>
        <dt>{invoice.kind === "credit" ? "Total credit" : "Total"}</dt>
        <dd>{money(invoice.totalCents)}</dd>
      </div>
      {invoice.credits.map((credit) => (
        <Fact key={credit.id} name={`Credit ${credit.number}`}>
          {money(-credit.totalCents)}
        </Fact>
      ))}
      {invoice.payments.map((p) => (
        <Fact key={p.id} name={`${p.amountCents < 0 ? "Refunded" : "Paid"} ${formatDate(p.receivedOn)}`}>
          {money(-p.amountCents)}
        </Fact>
      ))}
      {moved ? (
        <div className={styles.last}>
          <dt>{invoice.balanceCents < 0 ? "Overpaid" : "Left to pay"}</dt>
          <dd>{money(Math.abs(invoice.balanceCents))}</dd>
        </div>
      ) : null}
    </dl>
  );
}
