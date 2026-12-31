"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { formatMoney } from "@/domain/money";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { SelectField, TextField } from "@/ui/field";
import { Empty, Problem } from "@/ui/notice";
import { PageTop } from "@/ui/page-top";
import { useAction } from "@/ui/use-action";
import { MoneyLinks } from "../money-links";
import { saveDraft, send } from "./actions";
import { ClientLink, sentence, StartProject, Words } from "./estimate-list";
import styles from "./estimates.module.css";
import { DeleteDraft, LinkAgain } from "./sent-link";
import {
  asInput,
  blankLine,
  fieldsOf,
  isClean,
  problemsIn,
  readLine,
  shownAs,
  type EditedEstimate,
  type Fields,
  type Line,
  type Problems,
} from "./typed-estimate";

type Client = { id: string; name: string };

type Props = {
  estimate: EditedEstimate | null;
  clients: Client[];
  currency: string;
  today: string;
  /** The first save moved here from "new". */
  justSaved?: boolean;
};

/** One estimate: fields while it is a draft, words once it has been sent. */
export function EstimateEditor({ estimate, clients, currency, today, justSaved = false }: Props) {
  const [fields, setFields] = useState(() => fieldsOf(estimate));
  const [link, setLink] = useState<string | null>(null);
  const { status, lines } = shownAs(estimate, fields, link);
  const total = formatMoney(
    lines.reduce((sum, line) => sum + line.amountCents, 0),
    currency,
  );
  const clientName = clients.find((client) => client.id === fields.clientId)?.name ?? estimate?.clientName;
  const validUntil = fields.validUntil || null;

  return (
    <main>
      <PageTop
        here="/money"
        title={sentence(status, total, clientName, validUntil)}
        action={
          status === "accepted" && estimate && !estimate.projectId ? (
            <StartProject id={estimate.id} clientId={estimate.clientId} title={estimate.title} />
          ) : (
            <MoneyLinks here="/money/estimates" />
          )
        }
      />
      <section className={styles.sheet}>
        <Link href={"/money/estimates" as Route} className={styles.back}>
          All estimates
        </Link>
        {status === "draft" ? (
          <DraftForm
            id={estimate?.id ?? null}
            fields={fields}
            onChange={setFields}
            clients={clients}
            currency={currency}
            today={today}
            total={total}
            onSent={setLink}
            justSaved={justSaved}
          />
        ) : (
          <>
            {link ? <ClientLink url={link} name={clientName} /> : null}
            {!link && estimate ? <LinkAgain id={estimate.id} clientName={estimate.clientName} /> : null}
            <Words
              title={fields.title}
              clientName={clientName}
              validUntil={validUntil}
              lines={lines}
              currency={currency}
            />
          </>
        )}
      </section>
    </main>
  );
}

type FormProps = {
  id: string | null;
  fields: Fields;
  onChange: (fields: Fields) => void;
  clients: Client[];
  currency: string;
  today: string;
  total: string;
  onSent: (url: string) => void;
  justSaved: boolean;
};

function DraftForm({ id, fields, onChange, clients, currency, today, total, onSent, justSaved }: FormProps) {
  const router = useRouter();
  const saving = useAction();
  const sending = useAction();
  const [saved, setSaved] = useState(justSaved);
  const [asking, setAsking] = useState(false);
  // Null until a button is pressed, so nothing is wrong while it is first being typed.
  const [tried, setTried] = useState<{ sending: boolean } | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const problems = tried ? problemsIn(fields, tried.sending ? today : null) : null;
  const busy = saving.busy || sending.busy;

  useEffect(() => {
    form.current?.querySelector<HTMLElement>("[aria-invalid]")?.focus();
  }, [tried]);

  const change = (changed: Partial<Fields>) => {
    setSaved(false);
    onChange({ ...fields, ...changed });
  };
  const ready = (forSending: boolean) => {
    setTried({ sending: forSending });
    return isClean(problemsIn(fields, forSending ? today : null));
  };
  const save = () => {
    if (!ready(false)) return;
    saving.run(
      () => saveDraft(asInput(id, fields)),
      (savedId) => {
        setSaved(true);
        if (!id) router.replace(`/money/estimates/${savedId}?saved=1` as Route);
      },
    );
  };
  const confirmSend = () =>
    sending.run(
      () => send(asInput(id, fields)),
      ({ url }) => onSent(url),
    );
  const clientName = clients.find((client) => client.id === fields.clientId)?.name;

  if (!clients.length) {
    return <Empty action={<Link href={"/clients" as Route}>Add a client</Link>}>An estimate needs a client.</Empty>;
  }
  return (
    <form
      ref={form}
      className={styles.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <div className={styles.details}>
        <SelectField
          label="Client"
          required
          error={problems?.client}
          value={fields.clientId}
          onChange={(event) => change({ clientId: event.target.value })}
        >
          <option value="" disabled>
            Choose one
          </option>
          {clients.map((client) => (
            <option key={client.id} value={client.id}>
              {client.name}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Title"
          required
          maxLength={160}
          error={problems?.title}
          value={fields.title}
          onChange={(event) => change({ title: event.target.value })}
        />
        <TextField
          label="Good until"
          type="date"
          min={today}
          error={problems?.validUntil}
          value={fields.validUntil}
          onChange={(event) => change({ validUntil: event.target.value })}
        />
      </div>
      <Lines lines={fields.lines} problems={problems} currency={currency} onChange={(lines) => change({ lines })} />
      <p className={styles.total}>
        <span>Total</span>
        <b>{total}</b>
      </p>
      <Problem>{problems?.none ?? saving.error}</Problem>
      <div className={styles.actions}>
        <Button type="submit" disabled={busy}>
          Save draft
        </Button>
        <Button
          look="main"
          disabled={busy}
          onClick={() => {
            sending.setError(null);
            if (ready(true)) setAsking(true);
          }}
        >
          Send estimate
        </Button>
        {id ? <DeleteDraft id={id} title={fields.title} /> : null}
        <span role="status">{saved ? "Saved." : ""}</span>
      </div>
      <Dialog open={asking} onClose={() => setAsking(false)} title={`Send this to ${clientName}?`}>
        <div className={styles.confirm}>
          <p>
            It is for {total}. Once sent, it can&apos;t be changed or deleted. You get a link to send them yourself.
          </p>
          <Problem>{sending.error}</Problem>
          <div className={styles.actions}>
            <Button look="main" disabled={busy} onClick={confirmSend}>
              Send it
            </Button>
            <Button look="text" disabled={busy} onClick={() => setAsking(false)}>
              Not yet
            </Button>
          </div>
        </div>
      </Dialog>
    </form>
  );
}

type LinesProps = {
  lines: Line[];
  problems: Problems | null;
  currency: string;
  onChange: (lines: Line[]) => void;
};

function Lines({ lines, problems, currency, onChange }: LinesProps) {
  const list = useRef<HTMLDivElement>(null);
  /** Where the keyboard goes once the lines have changed: a line's description, or the first add button. */
  const [focus, setFocus] = useState<{ on: number | "add" } | null>(null);

  useEffect(() => {
    if (!focus) return;
    const target = focus.on === "add" ? "[data-add]" : `[data-line="${focus.on}"] input`;
    list.current?.querySelector<HTMLElement>(target)?.focus();
  }, [focus]);

  const add = (kind: Line["kind"]) => {
    const key = Math.max(-1, ...lines.map((line) => line.key)) + 1;
    const rate = lines.findLast((line) => line.kind === "hours")?.rate;
    onChange([...lines, blankLine(key, kind, rate)]);
    setFocus({ on: key });
  };
  const remove = (index: number) => {
    const rest = lines.filter((_, i) => i !== index);
    onChange(rest);
    setFocus({ on: rest[Math.max(0, index - 1)]?.key ?? "add" });
  };

  return (
    <div ref={list} className={styles.lines}>
      {lines.map((line, index) => (
        <LineFields
          key={line.key}
          line={line}
          number={index + 1}
          problems={problems?.lines[index]}
          currency={currency}
          onChange={(changed) => onChange(lines.map((other, i) => (i === index ? changed : other)))}
          onRemove={() => remove(index)}
        />
      ))}
      <div className={styles.actions}>
        <Button look="text" data-add onClick={() => add("hours")}>
          Add hours
        </Button>
        <Button look="text" onClick={() => add("fixed")}>
          Add a fixed amount
        </Button>
      </div>
    </div>
  );
}

type LineProps = {
  line: Line;
  number: number;
  problems: Problems["lines"][number] | undefined;
  currency: string;
  onChange: (line: Line) => void;
  onRemove: () => void;
};

function LineFields({ line, number, problems, currency, onChange, onRemove }: LineProps) {
  const field = (name: "description" | "hours" | "rate" | "amount") => ({
    value: line[name],
    error: problems?.[name],
    onChange: (event: { target: { value: string } }) => onChange({ ...line, [name]: event.target.value }),
  });
  const { amountCents } = readLine(line);
  return (
    <fieldset className={styles.line} data-line={line.key}>
      <legend className="visually-hidden">Line {number}</legend>
      <TextField label="Description" className={styles.description} {...field("description")} />
      {line.kind === "hours" ? (
        <>
          <TextField label="Hours" {...field("hours")} />
          <TextField label="Rate an hour" inputMode="decimal" {...field("rate")} />
        </>
      ) : (
        <TextField label="Amount" className={styles.amount} inputMode="decimal" {...field("amount")} />
      )}
      <b className={styles.sum}>{amountCents === null ? "" : formatMoney(amountCents, currency)}</b>
      <Button look="text" className={styles.remove} aria-label={`Remove line ${number}`} onClick={onRemove}>
        Remove
      </Button>
    </fieldset>
  );
}
