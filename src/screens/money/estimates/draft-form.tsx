import { useEffect, useId, useRef, useState } from "react";
import type { Result } from "@/data/refusal";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { SelectField, TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { PartActs } from "@/ui/part";
import { go } from "@/ui/route";
import { useAction } from "@/ui/use-action";
import bill from "../invoice-sheet.module.css";
import { removeEstimate, saveDraft, saveEstimatePdf } from "./estimate-actions";
import { formatRange } from "@/domain/money";
import type { Shared } from "./estimate-screen";
import s from "./estimates.module.css";
import { LinesForm } from "./lines-form";
import { addUp, asInput, atRateOf, isClean, problemsIn, sumsOf, type Fields, type Problems } from "./typed-estimate";

type Props = Shared & { fields: Fields; onChange: (fields: Fields) => void; total: string };

/** What was typed is saved first, so what was read is what is printed. */
async function saveAndNumber(typed: ReturnType<typeof asInput>): Promise<Result<NonNullable<Props["outcome"]>>> {
  const draft = await saveDraft(typed);
  if (!draft.ok) return draft;
  const id = draft.data;
  const pdf = await saveEstimatePdf(id);
  return { ok: true, data: pdf.ok ? { id, saved: pdf.data } : { id, problem: pdf.error } };
}

/** Everything on an estimate while it is a draft, and the two things to do with it. */
export function DraftForm({ page, outcome, onOutcome, fields, onChange, total }: Props) {
  const { today, currency } = page;
  const id = page.sheet?.id ?? null;
  const { run, busy, error, setError } = useAction();
  const [asking, setAsking] = useState<"number" | "delete" | null>(null);
  // Null until a button is pressed, so nothing is wrong while it is first being typed.
  const [tried, setTried] = useState<{ numberedOn: string | null } | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const problems = tried ? problemsIn(fields, tried.numberedOn) : null;
  const close = () => setAsking(null);

  useEffect(() => {
    form.current?.querySelector<HTMLElement>("[aria-invalid]")?.focus();
  }, [tried]);

  const change = (changed: Partial<Fields>) => {
    onOutcome(null);
    onChange({ ...fields, ...changed });
  };
  const ready = (numberedOn: string | null) => {
    setError(null);
    setTried({ numberedOn });
    return isClean(problemsIn(fields, numberedOn));
  };
  const saved = (now: NonNullable<Props["outcome"]>) => {
    onOutcome(now);
    if (!id) go(`/money/estimates/${now.id}`);
  };
  const save = () => {
    if (!ready(null)) return;
    run(
      () => saveDraft(asInput(id, fields)),
      (draft) => saved({ id: draft, saved: true }),
    );
  };
  const numberIt = () =>
    run(
      () => saveAndNumber(asInput(id, fields)),
      (now) => {
        close();
        saved(now);
      },
    );

  return (
    <form
      ref={form}
      className={s.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <Details page={page} fields={fields} problems={problems} onChange={change} />
      <LinesForm lines={fields.lines} problems={problems} currency={currency} onChange={(lines) => change({ lines })} />
      <Sums fields={fields} problem={problems?.tax} currency={currency} onChange={(tax) => change({ tax })} />
      <Note value={fields.note} onChange={(note) => change({ note })} />
      <Problem>{asking ? null : (problems?.none ?? error ?? outcome?.problem)}</Problem>
      <div className={s.actions}>
        <Button look="main" disabled={busy} onClick={() => ready(today) && setAsking("number")}>
          Save the PDF
        </Button>
        <Button type="submit" disabled={busy}>
          Save draft
        </Button>
        {id ? (
          <Button look="text" disabled={busy} onClick={() => setAsking("delete")}>
            Delete draft
          </Button>
        ) : null}
        <span role="status">{outcome?.saved ? "Saved." : ""}</span>
      </div>
      <Dialog open={asking === "number"} onClose={close} title="Give it its number?">
        <p>
          It is for {total}. It gets a number and today’s date, and then it can’t be changed or deleted. You can still
          copy it to a new version.
        </p>
        <Problem>{error}</Problem>
        <PartActs>
          <Button look="main" disabled={busy} onClick={numberIt}>
            Number it and save the PDF
          </Button>
          <Button onClick={close}>Not yet</Button>
        </PartActs>
      </Dialog>
      {id ? <DeleteDraft id={id} open={asking === "delete"} onClose={close} /> : null}
    </form>
  );
}

type SumsProps = {
  fields: Fields;
  problem: string | null | undefined;
  currency: string;
  onChange: (tax: string) => void;
};

/** The tax, and what it all comes to. */
function Sums({ fields, problem, currency, onChange }: SumsProps) {
  const { net, tax, total, points } = sumsOf(fields);
  const optional = fields.lines.filter((line) => line.optional);
  const row = (name: string, cents: typeof net) => (
    <div>
      <dt>{name}</dt>
      <dd>{formatRange(cents, currency)}</dd>
    </div>
  );
  return (
    <div className={s.sums}>
      <TextField
        label="Tax, percent"
        inputMode="decimal"
        error={problem}
        value={fields.tax}
        onChange={(event) => onChange(event.target.value)}
      />
      <dl>
        {points ? row("Subtotal", net) : null}
        {points ? row(`Tax at ${points / 100}%`, tax) : null}
        <div className={s.total}>
          <dt>Total</dt>
          <dd>{formatRange(total, currency)}</dd>
        </div>
        {optional.length ? row("Optional, not in the total", addUp(optional)) : null}
      </dl>
    </div>
  );
}

function DeleteDraft({ id, open, onClose }: { id: string; open: boolean; onClose: () => void }) {
  const { run, busy, error } = useAction();
  const gone = () => go("/money/estimates");
  return (
    <Dialog open={open} onClose={onClose} title="Delete this draft?">
      <p>Its lines are gone for good.</p>
      <Problem>{error}</Problem>
      <PartActs>
        <Button look="main" disabled={busy} onClick={() => run(() => removeEstimate(id), gone)}>
          Delete it
        </Button>
        <Button onClick={onClose}>Keep it</Button>
      </PartActs>
    </Dialog>
  );
}

type DetailsProps = {
  page: Shared["page"];
  fields: Fields;
  problems: Problems | null;
  onChange: (changed: Partial<Fields>) => void;
};

function Details({ page: { clients, today, usualRate }, fields, problems, onChange }: DetailsProps) {
  const rateOf = (clientId: string) => clients.find((client) => client.id === clientId)?.rate ?? usualRate;
  const choose = (clientId: string) =>
    onChange({ clientId, lines: atRateOf(fields.lines, rateOf(fields.clientId), rateOf(clientId)) });
  return (
    <div className={s.details}>
      <SelectField
        label="Client"
        required
        error={problems?.client}
        value={fields.clientId}
        onChange={(event) => choose(event.target.value)}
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
        onChange={(event) => onChange({ title: event.target.value })}
      />
      <TextField
        label="Good until"
        type="date"
        min={today}
        error={problems?.validUntil}
        value={fields.validUntil}
        onChange={(event) => onChange({ validUntil: event.target.value })}
      />
    </div>
  );
}

function Note({ value, onChange }: { value: string; onChange: (note: string) => void }) {
  const id = useId();
  return (
    <div className={bill.long}>
      <label htmlFor={id}>Note</label>
      <textarea id={id} rows={3} maxLength={2000} value={value} onChange={(event) => onChange(event.target.value)} />
      <small>Printed under the total.</small>
    </div>
  );
}
