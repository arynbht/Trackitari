import { useState, type ReactNode } from "react";
import type { RepeatingRow } from "@/data/repeating";
import { formatMoney } from "@/domain/money";
import { formatDate } from "@/domain/time";
import { useLoad } from "@/ui/app";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Link } from "@/ui/link";
import { Empty, Problem } from "@/ui/notice";
import { PageTop } from "@/ui/page-top";
import { PartActs } from "@/ui/part";
import { Unread } from "@/ui/unread";
import { useAction } from "@/ui/use-action";
import { MoneyLinks } from "./money-links";
import { end, loadRepeating, pause, resume } from "./repeating-actions";
import { RepeatingDialog, type ClientChoice } from "./repeating-dialog";
import { billsFor, headline, whenDue } from "./repeating-words";
import styles from "./repeating.module.css";

export function RepeatingScreen() {
  const { data, problem } = useLoad(loadRepeating);
  if (!data) return <Unread here="/money" problem={problem} />;
  return (
    <main>
      <PageTop
        here="/money"
        title={headline(data.rows, data.currency)}
        action={<MoneyLinks here="/money/repeating" />}
      />
      <Problem>{problem}</Problem>
      <RepeatingList {...data} />
    </main>
  );
}

type ListProps = {
  rows: RepeatingRow[];
  clients: ClientChoice[];
  /** The currency of each client's draft that isn't in the person's own. */
  drafts: Map<string, string>;
  currency: string;
  today: string;
};
type Asked = { what: "change" | "end"; row: RepeatingRow } | { what: "add"; row?: undefined } | null;

function RepeatingList({ rows, clients, drafts, currency, today }: ListProps) {
  const [asked, setAsked] = useState<Asked>(null);
  const close = () => setAsked(null);
  const addButton = (label: string) => (
    <Button look="main" onClick={() => setAsked({ what: "add" })}>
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
              <Row
                key={row.id}
                row={row}
                draftIn={drafts.get(row.clientId)}
                currency={currency}
                today={today}
                onAsk={(what) => setAsked({ what, row })}
              />
            ))}
          </ul>
          <p className={styles.aside}>
            Each one goes on the client’s draft when it is due. You look at it and send it.
          </p>
        </>
      ) : (
        <NoneYet canAdd={clients.some((client) => !client.archived)}>
          {addButton("Add your first repeating bill")}
        </NoneYet>
      )}
      <RepeatingDialog
        open={asked !== null && asked.what !== "end"}
        clients={clients}
        today={today}
        bill={asked?.row}
        onClose={close}
      />
      <EndDialog row={asked?.what === "end" ? asked.row : null} onClose={close} />
    </section>
  );
}

function NoneYet({ canAdd, children }: { canAdd: boolean; children: ReactNode }) {
  if (canAdd) {
    return (
      <Empty action={children}>
        Set up a retainer once, and it goes on the client’s draft invoice each time it is due.
      </Empty>
    );
  }
  const addClient = (
    <Link href="/clients" className={styles.next}>
      Add a client
    </Link>
  );
  return <Empty action={addClient}>A repeating bill needs a client to go to.</Empty>;
}

type RowProps = {
  row: RepeatingRow;
  draftIn: string | undefined;
  currency: string;
  today: string;
  onAsk: (what: "change" | "end") => void;
};

function Row({ row, draftIn, currency, today, onAsk }: RowProps) {
  const { run, busy, error } = useAction();
  const { id, standing, clientName, color, amountCents, endsOn, nextOn } = row;
  const act = (label: string, onClick: () => void) => (
    <Button look="text" aria-label={`${label} ${billsFor(row)} for ${clientName}`} disabled={busy} onClick={onClick}>
      {label}
    </Button>
  );
  return (
    <li className={styles.row}>
      <i className={styles.swatch} style={{ background: `var(--${color})` }} />
      <div className={styles.who}>
        <b>{clientName}</b>
        <span>{billsFor(row)}</span>
      </div>
      <span className={styles.when}>
        {whenDue(row, today)}
        {standing === "running" && endsOn ? <small>Until {formatDate(endsOn, "full")}</small> : null}
        {standing === "running" && draftIn && nextOn <= today ? (
          <small>Waits until you send or delete their draft in {draftIn}</small>
        ) : null}
      </span>
      <b className={styles.amount}>{amountCents ? formatMoney(amountCents, currency) : "By the hour"}</b>
      <div className={styles.act}>
        {act("Change", () => onAsk("change"))}
        {standing === "paused" ? act("Resume", () => run(() => resume(id))) : null}
        {standing === "running" ? act("Pause", () => run(() => pause(id))) : null}
        {act("End", () => onAsk("end"))}
      </div>
      <div className={styles.wrong}>
        <Problem>{error}</Problem>
      </div>
    </li>
  );
}

function EndDialog({ row, onClose }: { row: RepeatingRow | null; onClose: () => void }) {
  const { run, busy, error } = useAction();
  return (
    <Dialog open={row !== null} onClose={onClose} title="End this repeating bill?">
      {row ? (
        <>
          <p>{`${billsFor(row)} for ${row.clientName} stops being billed. The drafts and invoices it is on stay.`}</p>
          <Problem>{error}</Problem>
          <PartActs>
            <Button look="main" disabled={busy} onClick={() => run(() => end(row.id), onClose)}>
              End it
            </Button>
            <Button onClick={onClose}>Keep it</Button>
          </PartActs>
        </>
      ) : null}
    </Dialog>
  );
}
