import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatMoney } from "@/domain/money";
import { formatDate, formatMinutes, localDate } from "@/domain/time";
import { clientOverview, type ClientEstimate } from "@/server/client-page";
import { now } from "@/server/clock";
import { ClientTop } from "../../client-top";
import styles from "../../client.module.css";
import { DeadLink } from "../../dead-link";
import { AnswerForm } from "./answer-form";

export const metadata: Metadata = { title: { absolute: "Estimate" } };

export default async function ClientEstimatePage({ params }: PageProps<"/c/[token]/estimate/[id]">) {
  const { token, id } = await params;
  const found = await clientOverview(token);
  if (!found) return <DeadLink />;
  const estimate = found.estimates.find((row) => row.id === id);
  if (!estimate) notFound();
  const { owner, currency } = found;
  const total = formatMoney(estimate.totalCents, currency);
  const open = isOpen(estimate, localDate(now(), "UTC"));
  return (
    <main>
      <ClientTop from={owner.workspaceName} to={owner.clientName} title={headline(estimate, total, open)}>
        {open ? <AnswerForm token={token} id={id} amount={total} /> : null}
      </ClientTop>
      <section className={styles.estimate}>
        <ul>
          {estimate.lines.map((line) => (
            <li key={line.id}>
              <span>{line.description}</span>
              <span className={styles.hours}>{line.minutes ? `${formatMinutes(line.minutes)} hours` : ""}</span>
              <b>{formatMoney(line.amountCents, currency)}</b>
            </li>
          ))}
        </ul>
        <p className={styles.total}>
          <span>Total</span>
          <b>{total}</b>
        </p>
        <Link href={`/c/${token}` as Route}>Everything from {owner.workspaceName}</Link>
      </section>
    </main>
  );
}

const isOpen = ({ acceptedAt, declinedAt, validUntil }: ClientEstimate, today: string) =>
  !acceptedAt && !declinedAt && (!validUntil || validUntil >= today);

function headline({ title, acceptedAt, declinedAt, validUntil }: ClientEstimate, total: string, open: boolean) {
  if (acceptedAt) return `You said yes to ${title}, for ${total}.`;
  if (declinedAt) return `You said no to ${title}.`;
  if (!open && validUntil) return `${title} was an offer until ${formatDate(validUntil, "long")}.`;
  return `${title}, for ${total}.`;
}
