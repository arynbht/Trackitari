"use client";

import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { formatMoney } from "@/domain/money";
import { daysBetween, formatDate, formatMinutes } from "@/domain/time";
import type { Bill } from "@/server/client-year";
import { Button } from "@/ui/button";
import parts from "../_parts/parts.module.css";
import { Section } from "../_parts/section";
import styles from "./client.module.css";

type Props = { clientId: string; bills: Bill[]; today: string };

const FEW = 6;

/** What a client was sent, the newest first. */
export function Bills({ clientId, bills, today }: Props) {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? bills : bills.slice(0, FEW);
  return (
    <Section title="Invoices" action={<Link href={`/money?new=invoice&client=${clientId}` as Route}>New invoice</Link>}>
      {bills.length ? (
        <ul>
          {shown.map((bill) => (
            <BillRow key={bill.id} bill={bill} today={today} />
          ))}
        </ul>
      ) : (
        <p className={parts.none}>None yet. Finished work waits here until you draft the first one.</p>
      )}
      {bills.length > FEW ? (
        <Button look="text" className={parts.more} onClick={() => setShowAll(!showAll)}>
          {showAll ? "Show fewer" : `Show all ${bills.length} invoices`}
        </Button>
      ) : null}
    </Section>
  );
}

function BillRow({ bill, today }: { bill: Bill; today: string }) {
  const { id, number, issueDate, minutes, status, totalCents, currency } = bill;
  return (
    <li className={styles.bill}>
      <Link href={`/money/${id}` as Route}>{number ?? "Draft"}</Link>
      <span>
        {formatDate(issueDate)}
        {minutes ? `, ${formatMinutes(minutes)} of work` : null}
      </span>
      <span data-status={status}>{sayBill(bill, today)}</span>
      <b className={styles.right}>{formatMoney(totalCents, currency)}</b>
      {number ? (
        <a href={`/money/${id}/pdf`} download aria-label={`${number} as a PDF`}>
          PDF
        </a>
      ) : (
        <span />
      )}
    </li>
  );
}

function sayBill({ status, dueDate, balanceCents, totalCents, paidInDays, currency }: Bill, today: string): string {
  const left = balanceCents < totalCents ? `, ${formatMoney(balanceCents, currency)} left` : "";
  switch (status) {
    case "draft":
      return "Not sent yet";
    case "sent":
      return `Due ${formatDate(dueDate)}${left}`;
    case "overdue":
      return `${days(daysBetween(dueDate, today))} late${left}`;
    case "paid":
      return paidInDays === null ? "Paid" : `Paid in ${days(paidInDays)}`;
    case "void":
      return "Void";
    case "credit":
      return "Credit note";
  }
}

const days = (count: number) => `${count} ${count === 1 ? "day" : "days"}`;
