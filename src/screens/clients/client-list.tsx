import { Link } from "@/ui/link";
import { useState } from "react";
import { formatMoney } from "@/domain/money";
import type { ClientSummary } from "@/data/clients";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Empty } from "@/ui/notice";
import { go, parseRoute } from "@/ui/route";
import { ClientDialog } from "./client-dialog";
import styles from "./clients.module.css";
import { ProjectDialog } from "./project-dialog";

type Props = { clients: ClientSummary[]; currency: string; asked: string | null };

/** The address says which window is open, so the New menu can open one from any page. */
const show = (what: "client" | "project") => go(`/clients?new=${what}`);

/** A window that closes because the other one opened leaves the address to it. */
const close = (what: "client" | "project") => () => {
  if (parseRoute(window.location.hash).params.get("new") === what) go("/clients");
};

export function ClientList({ clients, currency, asked }: Props) {
  const [showArchived, setShowArchived] = useState(false);
  const active = clients.filter((client) => !client.archived);
  const shown = showArchived ? clients : active;
  const addClient = (label: string) => (
    <Button look="main" onClick={() => show("client")}>
      {label}
    </Button>
  );

  return (
    <section className={styles.list}>
      {clients.length ? (
        <>
          <div className={styles.head}>
            <h2>Your clients</h2>
            <div className={styles.adds}>
              <Button onClick={() => show("project")}>Add a project</Button>
              {addClient("Add a client")}
            </div>
          </div>
          {shown.length ? (
            <ul>
              {shown.map((client) => (
                <ClientRow key={client.id} client={client} currency={currency} />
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
        <Empty action={addClient("Add your first client")}>Time is logged against a client, so start with one.</Empty>
      )}
      <ClientDialog open={asked === "client"} onClose={close("client")} />
      {active.length ? (
        <ProjectDialog
          open={asked === "project"}
          onClose={close("project")}
          client={active}
          onAdded={(id) => go(`/projects/${id}`)}
        />
      ) : (
        <Dialog open={asked === "project"} onClose={close("project")} title="Add a project">
          <Empty action={addClient("Add a client")}>A project is for a client, so add the client first.</Empty>
        </Dialog>
      )}
    </section>
  );
}

function ClientRow({ client, currency }: { client: ClientSummary; currency: string }) {
  return (
    <li className={styles.row}>
      <i className={styles.swatch} style={{ background: `var(--${client.color})` }} />
      <div className={styles.who}>
        <Link href={`/clients/${client.id}`}>{client.name}</Link>
        <small>
          {client.projectCount} {client.projectCount === 1 ? "project" : "projects"}
          {client.archived ? ", archived" : null}
        </small>
      </div>
      <span className={styles.unbilled}>
        <b>{formatMoney(client.unbilledCents, currency)}</b> not billed
      </span>
    </li>
  );
}
