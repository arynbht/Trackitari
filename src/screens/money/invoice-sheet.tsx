import { Fragment, useState, type ReactNode } from "react";
import type { InvoiceSheet as Sheet, SheetGroup, SheetLine } from "@/data/invoice-sheet";
import { asksForMoney } from "@/domain/invoice-state";
import { formatMoney } from "@/domain/money";
import { formatDate, formatMinutes } from "@/domain/time";
import { Button } from "@/ui/button";
import { TextField } from "@/ui/field";
import { Link } from "@/ui/link";
import { Problem } from "@/ui/notice";
import { PartActs } from "@/ui/part";
import { useAction } from "@/ui/use-action";
import { typedAmount } from "../clients/project-dialog";
import { saveLines, takeOff } from "./draft-actions";
import s from "./invoice-sheet.module.css";

const monthAndDay = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", day: "numeric" });

/** "January 14" */
export const longDay = (date: string) => monthAndDay.format(new Date(`${date}T00:00:00Z`));

type Props = { sheet: Sheet; editing: boolean; onDone: () => void };

/** The invoice as the client reads it. It is paper, so it stays white at night. */
export function InvoiceSheet({ sheet, editing, onDone }: Props) {
  return (
    <article
      className={s.sheet}
      data-look="light"
      aria-label={`${sheet.creditFor ? "Credit" : "Invoice"} ${sheet.printedNumber}`}
    >
      <Head sheet={sheet} />
      {editing ? <LineEditor sheet={sheet} onDone={onDone} /> : <Lines sheet={sheet} />}
      <Totals sheet={sheet} />
      {sheet.note ? <p className={s.note}>{sheet.note}</p> : null}
      <HowToPay sheet={sheet} />
    </article>
  );
}

function Head({ sheet: { from, to, printedNumber, creditFor, issueDate, dueDate } }: { sheet: Sheet }) {
  const facts = [
    [creditFor ? "Credit" : "Invoice", printedNumber],
    ["Dated", formatDate(issueDate, "full")],
    creditFor ? ["Invoice", creditFor.printedNumber] : ["Due", formatDate(dueDate, "full")],
  ];
  return (
    <header className={s.head}>
      <address>
        <b>{from.name}</b>
        {from.address}
      </address>
      <address>
        <b>For {to.name}</b>
        {to.address}
      </address>
      <dl>
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </header>
  );
}

type GroupProps = { group: SheetGroup; currency: string; line: (line: SheetLine) => ReactNode };

/** A project's lines under its name and sum. The person's own lines have no name over them. */
function Group({ group, currency, line }: GroupProps) {
  return (
    <section className={s.group}>
      {group.heading ? (
        <h2>
          <span>{group.heading}</span>
          <span>{formatMoney(group.amountCents, currency)}</span>
        </h2>
      ) : null}
      <ul>
        {group.lines.map((one) => (
          <Fragment key={one.id}>{line(one)}</Fragment>
        ))}
      </ul>
    </section>
  );
}

const dayOf = ({ workDate }: SheetLine) => (workDate ? formatDate(workDate) : "");

const hoursOf = ({ minutes, rateCents }: SheetLine, currency: string) =>
  minutes === null || rateCents === null ? "" : `${formatMinutes(minutes)} at ${formatMoney(rateCents, currency)}`;

function Lines({ sheet: { groups, currency } }: { sheet: Sheet }) {
  const dated = groups.some((group) => group.lines.some((line) => line.workDate));
  return groups.map((group) => (
    <Group
      key={group.heading}
      group={group}
      currency={currency}
      line={(line) => (
        <li className={s.line} data-undated={!dated || undefined}>
          <span>{dayOf(line)}</span>
          <span>{line.description}</span>
          <span>{hoursOf(line, currency)}</span>
          <span>{formatMoney(line.amountCents, currency)}</span>
        </li>
      )}
    />
  ));
}

type Typed = { description?: string; amount?: string };
const NOTHING_NEW = { description: "", amount: "" };

/** What has been typed over the lines and not saved yet. It is saved all at once, so none of it is lost. */
function useLineEdits(invoiceId: string) {
  const [edits, setEdits] = useState<Record<string, Typed>>({});
  const [added, setAdded] = useState(NOTHING_NEW);
  const { run, busy, error } = useAction();
  const save = (lines: SheetLine[], onSaved?: () => void) =>
    run(
      () =>
        saveLines({
          invoiceId,
          edits: lines.flatMap((line) => {
            const typed = edits[line.id];
            return typed ? [{ id: line.id, description: line.description, ...typed }] : [];
          }),
          added: added.description.trim() || added.amount.trim() ? added : null,
        }),
      () => {
        setEdits({});
        setAdded(NOTHING_NEW);
        onSaved?.();
      },
    );
  const remove = (lineId: string) =>
    run(
      () => takeOff({ invoiceId, lineId }),
      () => setEdits((all) => Object.fromEntries(Object.entries(all).filter(([id]) => id !== lineId))),
    );
  const type = (lineId: string, typed: Typed) => setEdits({ ...edits, [lineId]: { ...edits[lineId], ...typed } });
  return { edits, type, added, setAdded, save, remove, busy, error };
}

type Edits = ReturnType<typeof useLineEdits>;

function LineEditor({ sheet, onDone }: { sheet: Sheet; onDone: () => void }) {
  const editor = useLineEdits(sheet.id);
  const lines = sheet.groups.flatMap((group) => group.lines);
  return (
    <form
      className={s.editor}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        editor.save(lines);
      }}
    >
      {sheet.groups.map((group) => (
        <Group
          key={group.heading}
          group={group}
          currency={sheet.currency}
          line={(line) => <EditLine line={line} currency={sheet.currency} editor={editor} />}
        />
      ))}
      <NewLine editor={editor} />
      <Problem>{editor.error}</Problem>
      <PartActs>
        <Button type="submit" disabled={editor.busy}>
          Add line
        </Button>
        <Button look="main" disabled={editor.busy} onClick={() => editor.save(lines, onDone)}>
          Done
        </Button>
      </PartActs>
    </form>
  );
}

/** An hourly line only takes new words: its amount is its hours at their rate. */
function EditLine({ line, currency, editor }: { line: SheetLine; currency: string; editor: Edits }) {
  const typed = editor.edits[line.id];
  const hourly = line.minutes !== null;
  const worth = `${hoursOf(line, currency)}, ${formatMoney(line.amountCents, currency)}`;
  return (
    <li className={s.edit}>
      <TextField
        label={hourly ? `${dayOf(line)}, ${worth}` : "What it is for"}
        className={hourly ? s.whole : ""}
        maxLength={2000}
        value={typed?.description ?? line.description}
        onChange={(event) => editor.type(line.id, { description: event.target.value })}
      />
      {hourly ? null : (
        <TextField
          label="Amount"
          inputMode="decimal"
          value={typed?.amount ?? typedAmount(line.amountCents)}
          onChange={(event) => editor.type(line.id, { amount: event.target.value })}
        />
      )}
      <Button
        look="text"
        aria-label={`Take off ${line.description || dayOf(line)}`}
        disabled={editor.busy}
        onClick={() => editor.remove(line.id)}
      >
        Take off
      </Button>
    </li>
  );
}

function NewLine({ editor: { added, setAdded } }: { editor: Edits }) {
  return (
    <div className={`${s.edit} ${s.added}`}>
      <TextField
        label="A line of your own"
        maxLength={2000}
        value={added.description}
        onChange={(event) => setAdded({ ...added, description: event.target.value })}
      />
      <TextField
        label="Its amount"
        inputMode="decimal"
        value={added.amount}
        onChange={(event) => setAdded({ ...added, amount: event.target.value })}
      />
    </div>
  );
}

type Row = { name: string; cents: number };

/** What stands between the lines and the total, and after it. Only what there is. */
function Totals({ sheet }: { sheet: Sheet }) {
  const { subtotalCents, discountCents, taxBasisPoints, taxCents, credits, payments, balanceCents } = sheet;
  const before: Row[] = [];
  if (discountCents || taxCents) before.push({ name: "Subtotal", cents: subtotalCents });
  if (discountCents) before.push({ name: "Discount", cents: -discountCents });
  if (taxCents) before.push({ name: `Tax at ${taxBasisPoints / 100}%`, cents: taxCents });
  const after: Row[] = [
    ...credits.map((credit) => ({ name: `Credit ${credit.printedNumber}`, cents: -credit.totalCents })),
    ...payments.map(({ amountCents, receivedOn }) => ({
      name: `${amountCents < 0 ? "Given back" : "Paid"} ${formatDate(receivedOn, "full")}`,
      cents: -amountCents,
    })),
  ];
  if (after.length && balanceCents > 0) after.push({ name: "Left to pay", cents: balanceCents });
  if (balanceCents < 0) after.push({ name: "Paid too much", cents: -balanceCents });
  const row = ({ name, cents }: Row, index: number) => (
    <div key={index}>
      <dt>{name}</dt>
      <dd>{formatMoney(cents, sheet.currency)}</dd>
    </div>
  );
  return (
    <dl className={s.totals}>
      {before.map(row)}
      <div className={s.total}>
        <dt>{sheet.creditFor ? "Total credit" : "Total"}</dt>
        <dd>{formatMoney(sheet.totalCents, sheet.currency)}</dd>
      </div>
      {after.map((one, index) => row(one, before.length + index))}
    </dl>
  );
}

function HowToPay({ sheet: { state, payTo, payNote, dueDate, printedNumber } }: { sheet: Sheet }) {
  const known = payTo.length > 0 || payNote !== "";
  if (!asksForMoney(state) || (!known && state !== "draft")) return null;
  const details = [...payTo];
  details.splice(2, 0, ["Reference", `Invoice ${printedNumber}`]);
  return (
    <section className={s.pay}>
      <h2>How to pay</h2>
      {payTo.length ? (
        <>
          <p>By bank transfer, by {longDay(dueDate)}. Please put the reference on it.</p>
          <dl>
            {details.map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </>
      ) : null}
      {payNote ? <p className={s.extra}>{payNote}</p> : null}
      {known ? null : (
        <p>
          Your bank details aren't on it yet, so <Link href="/settings">add them in Settings</Link>.
        </p>
      )}
    </section>
  );
}
