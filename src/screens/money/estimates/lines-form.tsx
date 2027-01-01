import { useEffect, useRef, useState } from "react";
import { formatRange } from "@/domain/money";
import { Button } from "@/ui/button";
import { TextField } from "@/ui/field";
import s from "./estimates.module.css";
import { blankLine, readLine, type Line, type Problems } from "./typed-estimate";

type LinesProps = { lines: Line[]; problems: Problems | null; currency: string; onChange: (lines: Line[]) => void };

export function LinesForm({ lines, problems, currency, onChange }: LinesProps) {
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
    <div ref={list} className={s.lines}>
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
      <div className={s.actions}>
        <Button look="text" data-add onClick={() => add("hours")}>
          Add hours
        </Button>
        <Button look="text" onClick={() => add("fixed")}>
          Add a fixed amount
        </Button>
      </div>
      <p className={s.quiet}>For a range, write both ends, such as 10 to 14.</p>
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
  const { amountCents, toAmountCents } = readLine(line);
  return (
    <fieldset className={s.line} data-line={line.key}>
      <legend className="visually-hidden">Line {number}</legend>
      <TextField label="Description" className={s.description} maxLength={2000} {...field("description")} />
      {line.kind === "hours" ? (
        <>
          <TextField label="Hours" {...field("hours")} />
          <TextField label="Rate an hour" inputMode="decimal" {...field("rate")} />
        </>
      ) : (
        <TextField label="Amount" className={s.amount} inputMode="decimal" {...field("amount")} />
      )}
      <b className={s.sum}>
        {amountCents === null ? "" : formatRange({ from: amountCents, to: toAmountCents ?? amountCents }, currency)}
      </b>
      <Button look="text" className={s.remove} aria-label={`Remove line ${number}`} onClick={onRemove}>
        Remove
      </Button>
      <label className={s.optional}>
        <input
          type="checkbox"
          checked={line.optional}
          onChange={(event) => onChange({ ...line, optional: event.target.checked })}
        />
        Optional
      </label>
    </fieldset>
  );
}
