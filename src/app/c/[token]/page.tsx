import type { Metadata, Route } from "next";
import Link from "next/link";
import { formatMoney } from "@/domain/money";
import { daysBetween, formatDate, localDate } from "@/domain/time";
import { clientOverview } from "@/server/client-page";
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
  const { owner, invoices } = found;
  const today = localDate(now(), "UTC");
  const owed = sum(invoices.filter((i) => i.status === "sent" || i.status === "overdue"));
  const late = sum(invoices.filter((i) => i.status === "overdue"));
  const currency = invoices[0]?.currency ?? "USD";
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
        attention={late ? `and ${late === owed ? "all" : formatMoney(late, currency)} of it is late.` : undefined}
      />
      <ul className={styles.list}>
        {invoices.map((invoice) => (
          <li key={invoice.id}>
            <Link href={`/c/${token}/${invoice.id}` as Route} data-status={invoice.status}>
              <span className={styles.number}>{invoice.number}</span>
              <span>{formatDate(invoice.issueDate, "long")}</span>
              <span className={styles.standing}>{standing(invoice, today)}</span>
              <b>{formatMoney(open(invoice) ? invoice.balanceCents : invoice.totalCents, invoice.currency)}</b>
            </Link>
          </li>
        ))}
        {invoices.length ? null : <li>Nothing has been sent to you yet.</li>}
      </ul>
    </main>
  );
}

type Row = NonNullable<Awaited<ReturnType<typeof clientOverview>>>["invoices"][number];

const open = ({ status }: Row) => status === "sent" || status === "overdue";
const sum = (rows: Row[]) => rows.reduce((total, row) => total + row.balanceCents, 0);

function standing(row: Row, today: string): string {
  if (row.status === "void") return "Canceled";
  if (row.status === "paid") return "Paid";
  const days = daysBetween(row.dueDate, today);
  return days > 0 ? `${days} ${days === 1 ? "day" : "days"} late` : `Due ${formatDate(row.dueDate)}`;
}
