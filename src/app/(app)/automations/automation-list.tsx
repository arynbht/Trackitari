"use client";

import { useId, useState } from "react";
import { formatMoney } from "@/domain/money";
import { RULES, sayRule } from "@/domain/rules";
import { formatDate } from "@/domain/time";
import type { AutomationRow, PastRun } from "@/server/automation-record";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Empty, Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { deleteAutomation, setAutomation, switchAllOff } from "./actions";
import { AutomationDialog, type Terms } from "./automation-dialog";
import styles from "./automations.module.css";
import { choreWords } from "./chore-words";

type Props = { rules: AutomationRow[]; currency: string };
/** What the window was opened for: a rule to change, or where a new one starts from. */
type Editing = { rule?: AutomationRow; start?: Terms };

const startingPoints = (currency: string): (Terms & { label: string })[] => [
  { label: "Remind late clients after 7 days", trigger: "invoice.overdue", action: "email_reminder", atLeast: 7 },
  { label: "Warn me at 80% of a budget", trigger: "project.budget", action: "notify_me", atLeast: 80 },
  {
    label: `Draft an invoice at ${formatMoney(100000, currency)} unbilled`,
    trigger: "client.unbilled",
    action: "draft_invoice",
    atLeast: 100000,
  },
];

export function AutomationList({ rules: all, currency }: Props) {
  const rules = all.filter((rule) => !rule.removed);
  const removed = all.filter((rule) => rule.removed);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [stopping, setStopping] = useState(false);

  return (
    <section className={styles.list}>
      {rules.length ? (
        <>
          <div className={styles.head}>
            <h2>Your automations</h2>
            <div className={styles.headActions}>
              {rules.some((rule) => rule.enabled) ? (
                <Button look="text" onClick={() => setStopping(true)}>
                  Switch everything off
                </Button>
              ) : null}
              <Button look="main" onClick={() => setEditing({})}>
                Add an automation
              </Button>
            </div>
          </div>
          <ul>
            {rules.map((rule) => (
              <Row key={rule.id} rule={rule} currency={currency} onChange={() => setEditing({ rule })} />
            ))}
          </ul>
        </>
      ) : (
        <Empty
          action={
            <div className={styles.starts}>
              {startingPoints(currency).map(({ label, ...start }) => (
                <Button key={label} onClick={() => setEditing({ start })}>
                  {label}
                </Button>
              ))}
              <Button look="text" onClick={() => setEditing({})}>
                Add an automation
              </Button>
            </div>
          }
        >
          Start with one of these, and see what it would do before you switch it on.
        </Empty>
      )}
      {removed.length ? (
        <>
          <h2 className={styles.removed}>Deleted</h2>
          <ul>
            {removed.map((rule) => (
              <RemovedRow key={rule.id} rule={rule} currency={currency} />
            ))}
          </ul>
        </>
      ) : null}
      <AutomationDialog
        open={editing !== null}
        currency={currency}
        rule={editing?.rule}
        start={editing?.start}
        onClose={() => setEditing(null)}
      />
      <Dialog open={stopping} onClose={() => setStopping(false)} title="Switch every automation off?">
        <SwitchAllOff onDone={() => setStopping(false)} />
      </Dialog>
    </section>
  );
}

function SwitchAllOff({ onDone }: { onDone: () => void }) {
  const { run, busy, error } = useAction();
  return (
    <div className={styles.form}>
      <p>None of them will do anything until you switch it on again.</p>
      <Problem>{error}</Problem>
      <div className={styles.buttons}>
        <Button look="main" disabled={busy} onClick={() => run(() => switchAllOff(undefined), onDone)}>
          Switch everything off
        </Button>
        <Button onClick={onDone}>Keep them on</Button>
      </div>
    </div>
  );
}

function sentenceOf({ trigger, action, atLeast }: AutomationRow, currency: string): string {
  const conditions = [{ field: RULES[trigger].field, is: "at_least", value: atLeast }];
  return sayRule({ trigger, action, conditions }, currency);
}

function Row({ rule, currency, onChange }: { rule: AutomationRow; currency: string; onChange: () => void }) {
  const [open, setOpen] = useState(false);
  const historyId = useId();
  const { run, busy, error } = useAction();
  const { id, enabled, runs } = rule;
  const sentence = sentenceOf(rule, currency);

  return (
    <li className={styles.row}>
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label={sentence}
        className={styles.switch}
        disabled={busy}
        // Off is at once. On goes through what it would do now, which may have changed since it was saved.
        onClick={() => (enabled ? run(() => setAutomation({ id, enabled: false })) : onChange())}
      >
        <i />
        <span aria-hidden>{enabled ? "On" : "Off"}</span>
      </button>
      <div className={styles.what}>
        <b>{sentence}</b>
        <LastDone run={runs[0]} />
      </div>
      <div className={styles.act}>
        {runs.length ? (
          <ShowRuns open={open} historyId={historyId} sentence={sentence} onPress={() => setOpen(!open)} />
        ) : null}
        <Button look="text" aria-label={`Change: ${sentence}`} onClick={onChange}>
          Change
        </Button>
        <DeleteAutomation id={id} sentence={sentence} hasRuns={runs.length > 0} />
      </div>
      {error ? (
        <div className={styles.under}>
          <Problem>{error}</Problem>
        </div>
      ) : null}
      {open ? <History id={historyId} runs={runs} /> : null}
    </li>
  );
}

type ShowProps = { open: boolean; historyId: string; sentence: string; onPress: () => void };

const ShowRuns = ({ open, historyId, sentence, onPress }: ShowProps) => (
  <Button
    look="text"
    aria-expanded={open}
    aria-controls={open ? historyId : undefined}
    aria-label={`${open ? "Hide" : "Show"} what it did: ${sentence}`}
    onClick={onPress}
  >
    {open ? "Hide what it did" : "Show what it did"}
  </Button>
);

/** A deleted automation does nothing more, but what it did still counts and can be read. */
function RemovedRow({ rule, currency }: { rule: AutomationRow; currency: string }) {
  const [open, setOpen] = useState(false);
  const historyId = useId();
  const sentence = sentenceOf(rule, currency);
  return (
    <li className={styles.row}>
      <div className={styles.gone}>
        <span>{sentence}</span>
        <LastDone run={rule.runs[0]} />
      </div>
      <div className={styles.act}>
        <ShowRuns open={open} historyId={historyId} sentence={sentence} onPress={() => setOpen(!open)} />
      </div>
      {open ? <History id={historyId} runs={rule.runs} /> : null}
    </li>
  );
}

function DeleteAutomation({ id, sentence, hasRuns }: { id: string; sentence: string; hasRuns: boolean }) {
  const [asking, setAsking] = useState(false);
  const { run, busy, error } = useAction();
  return (
    <>
      <Button look="text" aria-label={`Delete: ${sentence}`} onClick={() => setAsking(true)}>
        Delete
      </Button>
      <Dialog open={asking} onClose={() => setAsking(false)} title="Delete this automation?">
        <div className={styles.form}>
          <p>
            {sentence} It won’t do that again, and it can’t be brought back.
            {hasRuns ? " What it already did stays on record under Deleted." : ""}
          </p>
          <Problem>{error}</Problem>
          <div className={styles.buttons}>
            <Button
              look="main"
              disabled={busy}
              onClick={() =>
                run(
                  () => deleteAutomation(id),
                  () => setAsking(false),
                )
              }
            >
              Delete it
            </Button>
            <Button onClick={() => setAsking(false)}>Keep it</Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}

/** The newest thing it did, or tried to. */
function LastDone({ run }: { run?: PastRun }) {
  if (!run) return <span>Hasn’t done anything yet</span>;
  const { brief, todo } = choreWords(run);
  const date = formatDate(run.date);
  if (run.outcome === "nothing_to_do") return <span>Another automation had already sent it, {date}</span>;
  if (run.outcome === "failed") {
    return (
      <span className={styles.failed}>
        Couldn’t {todo}, {date}
      </span>
    );
  }
  return (
    <span>
      {run.outcome === "done" ? `${brief}, ${date}` : `Didn’t ${todo}, ${date}. The daily limit was reached.`}
    </span>
  );
}

function howItWent(run: PastRun): string {
  const { did, todo } = choreWords(run);
  if (run.outcome === "done") return `${did}.`;
  if (run.outcome === "failed") return `Couldn’t ${todo}. ${run.reason}`;
  if (run.outcome === "nothing_to_do")
    return `Didn’t ${todo}, because another automation had already sent it that day.`;
  return `Didn’t ${todo}, because the daily limit was reached.`;
}

function History({ id, runs }: { id: string; runs: PastRun[] }) {
  return (
    <ul id={id} className={`${styles.under} ${styles.history}`} aria-label="What it did">
      {runs.map((run) => (
        <li key={run.id} className={run.outcome === "failed" ? styles.failed : undefined}>
          <span>{formatDate(run.date)}</span>
          <span>{howItWent(run)}</span>
        </li>
      ))}
    </ul>
  );
}
