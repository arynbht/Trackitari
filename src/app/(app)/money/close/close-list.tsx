"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatMoney } from "@/domain/money";
import { formatMinutes } from "@/domain/time";
import type { CloseClient } from "@/server/close";
import { Button } from "@/ui/button";
import { Empty, Problem } from "@/ui/notice";
import { PageTop } from "@/ui/page-top";
import { useAction } from "@/ui/use-action";
import { MoneyLinks } from "../money-links";
import { draftAll } from "./actions";
import styles from "./close.module.css";

type Props = { rows: CloseClient[]; currency: string };

export function CloseList({ rows, currency }: Props) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  const [ticked, setTicked] = useState(() => new Set(rows.filter(startsTicked).map((row) => row.clientId)));
  const chosen = rows.filter((row) => ticked.has(row.clientId));
  const total = chosen.reduce((sum, row) => sum + row.readyCents, 0);
  const tick = (clientId: string, on: boolean) =>
    setTicked((before) => {
      const after = new Set(before);
      if (on) after.add(clientId);
      else after.delete(clientId);
      return after;
    });
  const draft = () =>
    run(
      () => draftAll(chosen.map((row) => row.clientId)),
      () => router.push("/money"),
    );

  return (
    <>
      <PageTop
        here="/money"
        title={rows.length ? `${formatMoney(total, currency)} is ready to bill.` : "There is nothing to bill."}
        action={<MoneyLinks here="/money" />}
      />
      <section className={styles.list}>
        {rows.length ? (
          <>
            <ul>
              {rows.map((row) => (
                <Row
                  key={row.clientId}
                  row={row}
                  currency={currency}
                  ticked={ticked.has(row.clientId)}
                  onTick={(on) => tick(row.clientId, on)}
                />
              ))}
            </ul>
            <div className={styles.go}>
              <Button look="main" disabled={busy || !chosen.length} onClick={draft}>
                {draftLabel(chosen.length)}
              </Button>
              <Problem>{error}</Problem>
            </div>
          </>
        ) : (
          <Empty action={<Link href="/money">Back to Money</Link>}>
            Everything you have finished is on an invoice.
          </Empty>
        )}
      </section>
    </>
  );
}

const startsTicked = (row: CloseClient) => row.canDraft && !row.noRateMinutes && !row.waiting.length;

function draftLabel(count: number): string {
  if (!count) return "Draft invoices";
  return count === 1 ? "Draft 1 invoice" : `Draft ${count} invoices`;
}

type RowProps = { row: CloseClient; currency: string; ticked: boolean; onTick: (on: boolean) => void };

function Row({ row, currency, ticked, onTick }: RowProps) {
  return (
    <li className={styles.row}>
      <label className={styles.client}>
        <input
          type="checkbox"
          checked={ticked}
          disabled={!row.canDraft}
          onChange={(event) => onTick(event.target.checked)}
        />
        <i className={styles.swatch} style={{ background: `var(--${row.color})` }} />
        <b>{row.clientName}</b>
      </label>
      <b className={styles.amount}>{formatMoney(row.readyCents, currency)}</b>
      <Looks row={row} />
    </li>
  );
}

/** What to sort out before this client is billed, each with the page that does it. */
function Looks({ row }: { row: CloseClient }) {
  const client = `/clients/${row.clientId}` as Route;
  const looks = [
    ...row.waiting.map((person) => ({
      key: person.userId,
      href: `/team?week=${person.week}` as Route,
      words: `${formatMinutes(person.minutes)} by ${person.name} is not approved yet`,
    })),
    ...(row.noRateMinutes
      ? [{ key: "rate", href: client, words: `${formatMinutes(row.noRateMinutes)} has no rate` }]
      : []),
    ...row.overBudget.map((project) => ({
      key: project.projectId,
      href: client,
      words: `${project.name} is at ${formatMinutes(project.minutes)}, past its budget of ${formatMinutes(project.budgetMinutes)}`,
    })),
  ];
  return looks.length ? (
    <ul className={styles.looks}>
      {looks.map((look) => (
        <li key={look.key}>
          <Link href={look.href}>{look.words}</Link>
        </li>
      ))}
    </ul>
  ) : null;
}
