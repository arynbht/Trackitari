"use client";

import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { formatMoney } from "@/domain/money";
import type { ClientSummary } from "@/server/clients";
import { Button } from "@/ui/button";
import { Empty } from "@/ui/notice";
import { ClientDialog } from "./client-dialog";
import styles from "./clients.module.css";

type Props = { clients: ClientSummary[]; currency: string; canManage: boolean };

export function ClientList({ clients, currency, canManage }: Props) {
  const [adding, setAdding] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const hasArchived = clients.some((client) => client.archived);
  const shown = clients.filter((client) => showArchived || !client.archived);
  const addButton = (label: string) =>
    canManage ? (
      <Button look="main" onClick={() => setAdding(true)}>
        {label}
      </Button>
    ) : null;

  return (
    <section className={styles.list}>
      {clients.length ? (
        <>
          <div className={styles.head}>
            <h2>Your clients</h2>
            {addButton("Add a client")}
          </div>
          {shown.length ? (
            <ul>
              {shown.map((client) => (
                <ClientRow key={client.id} client={client} currency={currency} showMoney={canManage} />
              ))}
            </ul>
          ) : (
            <p className={styles.none}>Every client here is archived.</p>
          )}
          {hasArchived ? (
            <Button look="text" className={styles.archive} onClick={() => setShowArchived(!showArchived)}>
              {showArchived ? "Hide archived" : "Show archived"}
            </Button>
          ) : null}
        </>
      ) : (
        <Empty action={addButton("Add your first client")}>
          {canManage
            ? "Time is logged against a client, so start with one."
            : "An owner or a manager adds clients. None are here yet."}
        </Empty>
      )}
      <ClientDialog open={adding} onClose={() => setAdding(false)} />
    </section>
  );
}

function ClientRow({ client, currency, showMoney }: { client: ClientSummary; currency: string; showMoney: boolean }) {
  return (
    <li className={styles.row}>
      <i className={styles.swatch} style={{ background: `var(--${client.color})` }} />
      <div className={styles.who}>
        {/* The client's own page doesn't exist yet, so the typed routes don't know it. */}
        <Link href={`/clients/${client.id}` as Route}>{client.name}</Link>
        <small>
          {client.projectCount} {client.projectCount === 1 ? "project" : "projects"}
          {client.archived ? ", archived" : null}
        </small>
      </div>
      {showMoney ? (
        <>
          <span className={styles.unbilled}>
            <b>{formatMoney(client.unbilledCents, currency)}</b> not billed
          </span>
          <span className={styles.owed}>
            <b>{formatMoney(client.balanceCents, currency)}</b> owed
            {client.overdue ? <em>, overdue</em> : null}
          </span>
        </>
      ) : null}
    </li>
  );
}
