import type { Metadata } from "next";
import Link from "next/link";
import { asUser } from "@/db/client";
import { formatMoney } from "@/domain/money";
import { formatMinutes, localDate } from "@/domain/time";
import { now } from "@/server/clock";
import { listClients } from "@/server/clients";
import { listInvoices } from "@/server/invoices";
import { pricesToBill } from "@/server/invoices-prices";
import { requireMember } from "@/server/member";
import { unbilledByClient, type Unbilled } from "@/server/unbilled";
import { Empty } from "@/ui/notice";
import { PageTop } from "@/ui/page-top";
import { DraftButton } from "./draft-button";
import { DuePicture } from "./due-picture";
import { InvoiceRows } from "./invoice-rows";
import { MoneyLinks } from "./money-links";
import styles from "./money.module.css";
import { NewInvoice } from "./new-invoice";
import { PriceRows } from "./price-rows";
import { owedHeadline } from "./words";

export const metadata: Metadata = { title: "Money" };

export default async function MoneyPage() {
  const member = await requireMember();
  if (!member.canManage) {
    return <PageTop here="/money" title="Only owners and managers can see invoices." />;
  }
  const today = localDate(now(), member.timezone);
  const { invoices, unbilled, prices, clients } = await asUser(member.userId, async (tx) => ({
    invoices: await listInvoices(tx, member),
    unbilled: await unbilledByClient(tx, member.workspaceId),
    prices: await pricesToBill(tx, member),
    clients: await listClients(tx, member),
  }));
  const toBill = clients
    .filter((client) => !client.archived)
    .map(({ id, name, unbilledCents }) => ({ id, name, cents: unbilledCents }));
  const open = invoices.filter((i) => i.status === "sent" || i.status === "overdue");
  return (
    <main>
      <PageTop here="/money" {...owedHeadline(invoices, member.currency)} action={<MoneyLinks here="/money" />}>
        {open.length ? <DuePicture rows={open} today={today} currency={member.currency} /> : null}
      </PageTop>
      <section className={styles.ready}>
        <h2 className={styles.heading}>
          <span>
            Ready to bill
            {unbilled.filter((row) => row.cents > 0).length >= 2 ? (
              <Link href="/money/close" className={styles.everyone}>
                Bill everyone
              </Link>
            ) : null}
          </span>
          <span>{formatMoney(total(unbilled), member.currency)}</span>
        </h2>
        <Ready rows={unbilled} currency={member.currency} />
        {prices.length ? <PriceRows prices={prices} currency={member.currency} /> : null}
      </section>
      <section className={styles.all}>
        <div className={styles.heading}>
          <h2>
            Invoices
            <Link href="/money/export" className={styles.everyone}>
              Export
            </Link>
          </h2>
          <NewInvoice clients={toBill} currency={member.currency} />
        </div>
        {invoices.length ? (
          <InvoiceRows invoices={invoices} today={today} />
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
