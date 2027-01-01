import { useState } from "react";
import type { RepeatingRow } from "@/data/repeating";
import { covers, LAST_DAY, ordinal, type Every } from "@/domain/repeat";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { SelectField, TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { typedAmount } from "../clients/project-dialog";
import { saveRepeating } from "./repeating-actions";
import styles from "./repeating.module.css";

export type ClientChoice = { id: string; name: string; archived: boolean };

type FormProps = { clients: ClientChoice[]; today: string; bill?: RepeatingRow; onDone: () => void };
type Props = Omit<FormProps, "onDone"> & { open: boolean; onClose: () => void };

const HOW_OFTEN: [Every, string][] = [
  ["week", "Every week"],
  ["month", "Every month"],
  ["quarter", "Every quarter"],
  ["year", "Every year"],
];

const DAYS = Array.from({ length: LAST_DAY }, (_, i) => i + 1);

/** Adds a repeating bill, or changes `bill` when one is given. */
export function RepeatingDialog({ open, onClose, ...form }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title={form.bill ? "Change this repeating bill" : "Add a repeating bill"}>
      <RepeatingForm {...form} onDone={onClose} />
    </Dialog>
  );
}

type TypedLine = { description: string; amountCents: string };
const EMPTY: TypedLine = { description: "", amountCents: "" };

/** A monthly bill on the 1st, until something else is chosen. */
const NEW = {
  clientId: "",
  lines: [EMPTY],
  withHours: false,
  every: "month" as Every,
  dayOfMonth: "1",
  nextOn: "",
  endsOn: "",
};
type Fields = typeof NEW;

function fieldsOf(bill: RepeatingRow): Fields {
  const { clientId, withHours, every, nextOn, endsOn } = bill;
  const lines = bill.lines.map((line) => ({ ...line, amountCents: typedAmount(line.amountCents) }));
  return {
    ...{ clientId, withHours, every, nextOn, endsOn: endsOn ?? "" },
    lines: lines.length ? lines : [EMPTY],
    dayOfMonth: every === "month" ? String(Number(nextOn.slice(8))) : NEW.dayOfMonth,
  };
}

/** A line with nothing in it is left out. */
function toSend({ lines, every, dayOfMonth, nextOn, ...rest }: Fields, id: string | null) {
  const typed = lines.filter((line) => line.description.trim() || line.amountCents.trim());
  const rhythm = every === "month" ? { every, dayOfMonth: Number(dayOfMonth) } : { every, nextOn };
  return { id, ...rest, lines: typed, rhythm };
}

function RepeatingForm({ clients, today, bill, onDone }: FormProps) {
  const [fields, setFields] = useState(() => (bill ? fieldsOf(bill) : NEW));
  const set = (change: Partial<Fields>) => setFields({ ...fields, ...change });
  const { run, busy, error } = useAction();
  const choices = clients.filter((client) => !client.archived || client.id === bill?.clientId);
  return (
    <form
      className={styles.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        run(() => saveRepeating(toSend(fields, bill?.id ?? null)), onDone);
      }}
    >
      <SelectField label="Client" value={fields.clientId} onChange={(event) => set({ clientId: event.target.value })}>
        <option value="">Choose a client</option>
        {choices.map((client) => (
          <option key={client.id} value={client.id}>
            {client.name}
          </option>
        ))}
      </SelectField>
      <Lines fields={fields} set={set} today={today} />
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={fields.withHours}
          onChange={(event) => set({ withHours: event.target.checked })}
        />
        Bill their hours too, up to the day before
      </label>
      <When fields={fields} set={set} today={today} />
      <Problem>{error}</Problem>
      <div>
        <Button look="main" type="submit" disabled={busy}>
          {bill ? "Save changes" : "Add repeating bill"}
        </Button>
      </div>
    </form>
  );
}

type PartProps = { fields: Fields; set: (change: Partial<Fields>) => void; today: string };

function Lines({ fields: { lines, every }, set, today }: PartProps) {
  const change = (index: number, typed: Partial<TypedLine>) =>
    set({ lines: lines.map((line, i) => (i === index ? { ...line, ...typed } : line)) });
  const nth = (index: number) => (index ? `, line ${index + 1}` : "");
  return (
    <div className={styles.lines}>
      {lines.map((line, index) => (
        <div key={index} className={styles.line}>
          <TextField
            label={`What it is for${nth(index)}`}
            maxLength={500}
            value={line.description}
            onChange={(event) => change(index, { description: event.target.value })}
          />
          <TextField
            label={`Amount${nth(index)}`}
            inputMode="decimal"
            value={line.amountCents}
            onChange={(event) => change(index, { amountCents: event.target.value })}
          />
        </div>
      ))}
      <small>
        {`The invoice adds the time, such as Hosting, ${covers(today, every)}.`}
        {lines.length > 1 ? " Empty a line to drop it." : ""}
      </small>
      <Button look="text" onClick={() => set({ lines: [...lines, EMPTY] })}>
        Add another line
      </Button>
    </div>
  );
}

function When({ fields: { every, dayOfMonth, nextOn, endsOn }, set, today }: PartProps) {
  return (
    <>
      <div className={styles.pair}>
        <SelectField label="How often" value={every} onChange={(event) => set({ every: event.target.value as Every })}>
          {HOW_OFTEN.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        {every === "month" ? (
          <SelectField
            label="Day of the month"
            value={dayOfMonth}
            onChange={(event) => set({ dayOfMonth: event.target.value })}
          >
            {DAYS.map((day) => (
              <option key={day} value={day}>
                {ordinal(day)}
              </option>
            ))}
          </SelectField>
        ) : (
          <TextField
            label="Next bill on"
            type="date"
            min={today}
            hint={every === "week" ? "Then the same day every week." : "A day from 1 to 28, which every month has."}
            value={nextOn}
            onChange={(event) => set({ nextOn: event.target.value })}
          />
        )}
      </div>
      <TextField
        label="Last day, if it ends"
        type="date"
        min={today}
        hint="No bill is made after it."
        value={endsOn}
        onChange={(event) => set({ endsOn: event.target.value })}
      />
    </>
  );
}
