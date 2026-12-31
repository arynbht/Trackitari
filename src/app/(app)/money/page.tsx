import type { Metadata, Route } from "next";
import Link from "next/link";
import { asUser } from "@/db/client";
import { formatMoney } from "@/domain/money";
import { formatMinutes, localDate } from "@/domain/time";
import { now } from "@/server/clock";
import { listInvoices, type InvoiceRow } from "@/server/invoices";
import { requireMember } from "@/server/member";
import { unbilledByClient, type Unbilled } from "@/server/unbilled";
import { Empty } from "@/ui/notice";
import { PageTop } from "@/ui/page-top";
import { DraftButton } from "./draft-button";
import { DuePicture } from "./due-picture";
import styles from "./money.module.css";
import { owedHeadline, standing } from "./words";

export const metadata: Metadata = { title: "Money" };

export default async function MoneyPage() {
  const member = await requireMember();
  if (!member.canManage) {
    return <PageTop here="/money" title="Only owners and managers can see invoices." />;
  }
  const today = localDate(now(), member.timezone);
  const { invoices, unbilled } = await asUser(member.userId, async (tx) => ({
    invoices: await listInvoices(tx, member),
    unbilled: await unbilledByClient(tx, member.workspaceId),
  }));
  const open = invoices.filter((i) => i.status === "sent" || i.status === "overdue");
  return (
    <main>
      <PageTop here="/money" {...owedHeadline(invoices, member.currency)}>
        {open.length ? <DuePicture rows={open} today={today} currency={member.currency} /> : null}
      </PageTop>
      <section className={styles.ready}>
        <h2 className={styles.heading}>
          <span>Ready to bill</span>
          <span>{formatMoney(total(unbilled), member.currency)}</span>
        </h2>
        <Ready rows={unbilled} currency={member.currency} />
      </section>
      <section className={styles.all}>
        <h2 className={styles.heading}>Invoices</h2>
        {invoices.length ? (
          <ul>
            {invoices.map((invoice) => (
              <Invoice key={invoice.id} invoice={invoice} today={today} />
            ))}
          </ul>
        ) : (
          <Empty>Your invoices will be listed here. Draft the first one from the time above.</Empty>
        )}
      </section>
    </main>
  );
}

const total = (rows: Unbilled[]) => rows.reduce((sum, row) => sum + row.cents, 0);

function Ready({ rows, currency }: { rows: Unbilled[]; currency: string }) {
  if (!rows.length) return <p>Everything you have finished is on an invoice.</p>;
  const most = Math.max(...rows.map((row) => row.cents));
  return (
    <ul>
      {rows.map((row) => (
        <li key={row.clientId} className={styles.readyRow}>
          <span>{row.clientName}</span>
          <span className={styles.track}>
            <i style={{ width: `${(row.cents / most) * 100}%`, background: `var(--${row.color})` }} />
          </span>
          <span className={styles.hours}>{formatMinutes(row.minutes)}</span>
          <b>{formatMoney(row.cents, currency)}</b>
          <DraftButton clientId={row.clientId} clientName={row.clientName} />
        </li>
      ))}
    </ul>
  );
}

function Invoice({ invoice, today }: { invoice: InvoiceRow; today: string }) {
  const { status, balanceCents, totalCents, currency } = invoice;
  const partly = balanceCents !== totalCents && balanceCents > 0;
  return (
    <li>
      <Link href={`/money/${invoice.id}` as Route} className={styles.row} data-status={status}>
        <i style={{ background: `var(--${invoice.color})` }} />
        <span className={styles.client}>{invoice.clientName}</span>
        <span className={styles.number}>{invoice.number ?? "Draft"}</span>
        <span className={styles.standing}>{standing(invoice, today)}</span>
        <span className={styles.left}>{partly ? `${formatMoney(balanceCents, currency)} left` : ""}</span>
        <b>{formatMoney(totalCents, currency)}</b>
      </Link>
    </li>
  );
}
