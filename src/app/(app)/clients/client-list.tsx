"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { formatMoney } from "@/domain/money";
import type { ClientSummary } from "@/server/clients";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Empty } from "@/ui/notice";
import { ClientDialog } from "./client-dialog";
import styles from "./clients.module.css";
import { ProjectDialog } from "./project-dialog";

type Props = { clients: ClientSummary[]; currency: string; canManage: boolean };

/** The address says which window is open, so the New menu can open one from any page. */
const show = (what: "client" | "project") => window.history.replaceState(null, "", `/clients?new=${what}`);

/** A window that closes because the other one opened leaves the address to it. */
const close = (what: "client" | "project") => () => {
  if (new URLSearchParams(window.location.search).get("new") === what)
    window.history.replaceState(null, "", "/clients");
};

export function ClientList({ clients, currency, canManage }: Props) {
  const router = useRouter();
  const asked = useSearchParams().get("new");
  const adding = canManage ? asked : null;
  const [showArchived, setShowArchived] = useState(false);
  const active = clients.filter((client) => !client.archived);
  const shown = showArchived ? clients : active;
  const addClient = (label: string) =>
    canManage ? (
      <Button look="main" onClick={() => show("client")}>
        {label}
      </Button>
    ) : null;

  return (
    <section className={styles.list}>
      {clients.length ? (
        <>
          <div className={styles.head}>
            <h2>Your clients</h2>
            {canManage ? (
              <div className={styles.adds}>
                <Button onClick={() => show("project")}>Add a project</Button>
                {addClient("Add a client")}
              </div>
            ) : null}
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
          {active.length < clients.length ? (
            <Button look="text" className={styles.archive} onClick={() => setShowArchived(!showArchived)}>
              {showArchived ? "Hide archived" : "Show archived"}
            </Button>
          ) : null}
        </>
      ) : (
        <Empty action={addClient("Add your first client")}>
          {canManage
            ? "Time is logged against a client, so start with one."
            : "An owner or a manager adds clients. None are here yet."}
        </Empty>
      )}
      <ClientDialog open={adding === "client"} onClose={close("client")} />
      {active.length ? (
        <ProjectDialog
          open={adding === "project"}
          onClose={close("project")}
          client={active}
          onAdded={(id) => router.replace(`/projects/${id}` as Route)}
        />
      ) : (
        <Dialog open={adding === "project"} onClose={close("project")} title="Add a project">
          <Empty action={addClient("Add a client")}>A project is for a client, so add the client first.</Empty>
        </Dialog>
      )}
    </section>
  );
}

function ClientRow({ client, currency, showMoney }: { client: ClientSummary; currency: string; showMoney: boolean }) {
  return (
    <li className={styles.row}>
      <i className={styles.swatch} style={{ background: `var(--${client.color})` }} />
      <div className={styles.who}>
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
