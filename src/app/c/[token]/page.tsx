import type { Metadata, Route } from "next";
import Link from "next/link";
import { formatMoney } from "@/domain/money";
import { daysBetween, formatDate, localDate } from "@/domain/time";
import { clientOverview, type ClientEstimate } from "@/server/client-page";
import { now } from "@/server/clock";
import { ClientTop } from "./client-top";
import styles from "./client.module.css";
import { DeadLink } from "./dead-link";

export async function generateMetadata({ params }: PageProps<"/c/[token]">): Promise<Metadata> {
  const found = await clientOverview((await params).token);
  return { title: { absolute: found ? `Invoices from ${found.owner.workspaceName}` : "This link is off" } };
}

export default async function ClientPage({ params }: PageProps<"/c/[token]">) {
  const { token } = await params;
  const found = await clientOverview(token);
  if (!found) return <DeadLink />;
  const { owner, currency, invoices, estimates } = found;
  const today = localDate(now(), "UTC");
  const owed = sum(invoices.filter((i) => i.status === "sent" || i.status === "overdue"));
  const late = sum(invoices.filter((i) => i.status === "overdue"));
  const back = -sum(invoices.filter((i) => i.status === "paid" && i.balanceCents < 0));
  return (
    <main>
      <ClientTop
        from={owner.workspaceName}
        to={owner.clientName}
        title={
          owed
            ? `You owe ${owner.workspaceName} ${formatMoney(owed, currency)}${late ? "," : "."}`
            : "You are all paid up."
        }
        attention={
          late
            ? `and ${late === owed ? "all" : formatMoney(late, currency)} of it is late.`
            : back
              ? `${owner.workspaceName} owes you ${formatMoney(back, currency)} back.`
              : undefined
        }
      />
      {estimates.length ? (
        <section className={styles.part}>
          <h2>Estimates</h2>
          <ul className={styles.list}>
            {estimates.map((estimate) => (
              <li key={estimate.id}>
                <Link href={`/c/${token}/estimate/${estimate.id}` as Route} className={styles.offer}>
                  <span className={styles.number}>{estimate.title}</span>
                  <span className={styles.standing}>{offer(estimate, today)}</span>
                  <b>{formatMoney(estimate.totalCents, currency)}</b>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className={styles.part}>
        {estimates.length ? <h2>Invoices</h2> : null}
        <ul className={styles.list}>
          {invoices.map((invoice) => (
            <li key={invoice.id}>
              <Link href={`/c/${token}/${invoice.id}` as Route} data-status={invoice.status}>
                <span className={styles.number}>{invoice.number}</span>
                <span>{formatDate(invoice.issueDate, "long")}</span>
                <span className={styles.standing}>{standing(invoice, today)}</span>
                <b>{formatMoney(shown(invoice), invoice.currency)}</b>
              </Link>
            </li>
          ))}
          {invoices.length ? null : <li>Nothing has been sent to you yet.</li>}
        </ul>
      </section>
    </main>
  );
}

type Row = NonNullable<Awaited<ReturnType<typeof clientOverview>>>["invoices"][number];

const open = ({ status }: Row) => status === "sent" || status === "overdue";
const shown = (row: Row) => {
  if (open(row)) return row.balanceCents;
  return row.status === "credit" ? -row.totalCents : row.totalCents;
};
const sum = (rows: Row[]) => rows.reduce((total, row) => total + row.balanceCents, 0);

function offer({ acceptedAt, declinedAt, validUntil }: ClientEstimate, today: string): string {
  if (acceptedAt) return "You said yes";
  if (declinedAt) return "You said no";
  if (!validUntil) return "Waiting for your answer";
  return validUntil < today ? `Ran out ${formatDate(validUntil)}` : `Answer by ${formatDate(validUntil)}`;
}

function standing(row: Row, today: string): string {
  if (row.status === "void") return "Canceled";
  if (row.status === "credit") return `Credit, off ${row.creditFor}`;
  if (row.status === "paid") {
    if (row.balanceCents < 0) return `Paid, ${formatMoney(-row.balanceCents, row.currency)} comes back`;
    return row.creditedCents === row.totalCents ? "Credited in full" : "Paid";
  }
  const days = daysBetween(row.dueDate, today);
  return days > 0 ? `${days} ${days === 1 ? "day" : "days"} late` : `Due ${formatDate(row.dueDate)}`;
}
