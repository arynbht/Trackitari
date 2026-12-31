"use client";

import Link from "next/link";
import { useState } from "react";
import { formatMoney } from "@/domain/money";
import { formatDate } from "@/domain/time";
import type { RepeatingRow } from "@/server/repeating";
import { Button } from "@/ui/button";
import { Empty, Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { pauseRepeating, resumeRepeating } from "./actions";
import { ordinal, RepeatingDialog, type ClientChoice } from "./repeating-dialog";
import styles from "./repeating.module.css";

type Props = { rows: RepeatingRow[]; clients: ClientChoice[]; currency: string };

export function RepeatingList({ rows, clients, currency }: Props) {
  /** The bill being changed, "new" while one is being added, or null with the window shut. */
  const [editing, setEditing] = useState<RepeatingRow | "new" | null>(null);
  const addButton = (label: string) => (
    <Button look="main" onClick={() => setEditing("new")}>
      {label}
    </Button>
  );

  return (
    <section className={styles.list}>
      {rows.length ? (
        <>
          <div className={styles.head}>
            <h2>Repeating bills</h2>
            {addButton("Add a repeating bill")}
          </div>
          <ul>
            {rows.map((row) => (
              <Row key={row.id} row={row} currency={currency} onChange={() => setEditing(row)} />
            ))}
          </ul>
        </>
      ) : clients.some((client) => !client.archived) ? (
        <Empty action={addButton("Add your first repeating bill")}>
          Set up a retainer once, and each month it goes on the client’s draft invoice.
        </Empty>
      ) : (
        <Empty action={<Link href="/clients">Add a client</Link>}>A repeating bill needs a client to go to.</Empty>
      )}
      <RepeatingDialog
        open={editing !== null}
        clients={clients}
        bill={editing === "new" ? undefined : (editing ?? undefined)}
        onClose={() => setEditing(null)}
      />
    </section>
  );
}

function Row({ row, currency, onChange }: { row: RepeatingRow; currency: string; onChange: () => void }) {
  const { run, busy, error } = useAction();
  const toggle = row.paused ? { label: "Resume", action: resumeRepeating } : { label: "Pause", action: pauseRepeating };
  const named = (verb: string) => `${verb} ${row.description} for ${row.clientName}`;

  return (
    <li className={styles.row}>
      <i className={styles.swatch} style={{ background: `var(--${row.color})` }} />
      <div className={styles.who}>
        <b>{row.clientName}</b>
        <span>{row.description}</span>
      </div>
      <span className={styles.when}>
        {row.paused ? "Paused" : `On the ${ordinal(row.dayOfMonth ?? 1)}, next ${formatDate(row.nextOn)}`}
      </span>
      <b className={styles.amount}>{formatMoney(row.amountCents, currency)}</b>
      <div className={styles.act}>
        <Button look="text" aria-label={named("Change")} onClick={onChange}>
          Change
        </Button>
        <Button
          look="text"
          aria-label={named(toggle.label)}
          disabled={busy}
          onClick={() => run(() => toggle.action(row.id))}
        >
          {toggle.label}
        </Button>
      </div>
      <div className={styles.wrong}>
        <Problem>{error}</Problem>
      </div>
    </li>
  );
}
