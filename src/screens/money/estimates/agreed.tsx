/** What the client said yes to: asked when there are choices or ranges, and shown after. */
import { useState } from "react";
import type { EstimateLine, EstimateSheet } from "@/data/estimate-sheet";
import type { Agreed } from "@/data/estimates";
import { taxOn } from "@/domain/credit";
import { readLength } from "@/domain/length";
import { formatMoney, hourlyAmount, parseMoney } from "@/domain/money";
import { formatMinutes } from "@/domain/time";
import { Button } from "@/ui/button";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { PartActs } from "@/ui/part";
import { useAction } from "@/ui/use-action";
import { typedAmount } from "../../clients/project-dialog";
import { answer } from "./estimate-actions";
import { priceOf } from "./estimate-words";
import s from "./estimates.module.css";
import { typedHours } from "./typed-estimate";

const isRange = (line: EstimateLine) => line.toAmountCents !== null;

/** Whether a yes needs more than a yes. */
export const leavesAChoice = ({ lines }: EstimateSheet) => lines.some((line) => line.optional || isRange(line));

type Typed = { taken: Set<string>; values: Record<string, string> };

/** Minutes of hours, or cents of a fixed amount. Null when it can't be read or is outside the range. */
function readAgreed(line: EstimateLine, typed: string | undefined): number | null {
  const low = line.minutes ?? line.amountCents;
  if (typed === undefined) return low;
  const said = line.minutes === null ? parseMoney(typed) : readLength(typed);
  const high = (line.minutes === null ? line.toAmountCents : line.toMinutes) ?? low;
  return said !== null && said >= low && said <= high ? said : null;
}

const centsOf = ({ minutes, rateCents }: EstimateLine, said: number) =>
  minutes === null ? said : hourlyAmount(said, rateCents ?? 0);

const lowOf = (line: EstimateLine) =>
  line.minutes === null ? typedAmount(line.amountCents) : typedHours(line.minutes);

function betweenOf({ minutes, toMinutes, amountCents, toAmountCents }: EstimateLine, currency: string) {
  return minutes === null
    ? `${formatMoney(amountCents, currency)} and ${formatMoney(toAmountCents ?? 0, currency)}`
    : `${formatMinutes(minutes)} and ${formatMinutes(toMinutes ?? 0)}`;
}

export function AgreedForm({ sheet, onDone }: { sheet: EstimateSheet; onDone: () => void }) {
  const { id, lines, currency, taxBasisPoints } = sheet;
  const [typed, setTyped] = useState<Typed>({ taken: new Set(), values: {} });
  const [tried, setTried] = useState(false);
  const { run, busy, error } = useAction();
  const counted = lines.filter((line) => !line.optional || typed.taken.has(line.id));
  const read = counted.map((line) => ({ line, said: readAgreed(line, typed.values[line.id]) }));
  const net = read.reduce((sum, { line, said }) => sum + (said === null ? 0 : centsOf(line, said)), 0);
  const total = formatMoney(net + taxOn(net, taxBasisPoints), currency);
  const save = () => {
    setTried(true);
    const agreed: Agreed = {};
    for (const { line, said } of read) {
      if (said === null) return;
      agreed[line.id] = said;
    }
    run(() => answer({ id, answer: "accepted", agreed }), onDone);
  };
  const take = (line: EstimateLine, takes: boolean) => {
    const taken = new Set(typed.taken);
    if (takes) taken.add(line.id);
    else taken.delete(line.id);
    setTyped({ ...typed, taken });
  };
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <ul className={s.agreeing}>
        {lines
          .filter((line) => line.optional || isRange(line))
          .map((line) => {
            const takes = counted.includes(line);
            const wrong = tried && takes && readAgreed(line, typed.values[line.id]) === null;
            return (
              <li key={line.id}>
                {line.optional ? (
                  <label className={s.take}>
                    <input type="checkbox" checked={takes} onChange={(event) => take(line, event.target.checked)} />
                    <span>{line.description}</span>
                    <b>{priceOf(line, currency)}</b>
                  </label>
                ) : null}
                {isRange(line) && takes ? (
                  <TextField
                    label={`${line.minutes === null ? "Amount" : "Hours"} agreed for ${line.description}`}
                    inputMode={line.minutes === null ? "decimal" : undefined}
                    value={typed.values[line.id] ?? lowOf(line)}
                    hint={`Between ${betweenOf(line, currency)}.`}
                    error={wrong ? `Enter something between ${betweenOf(line, currency)}.` : null}
                    onChange={(event) =>
                      setTyped({ ...typed, values: { ...typed.values, [line.id]: event.target.value } })
                    }
                  />
                ) : null}
              </li>
            );
          })}
      </ul>
      <p className={s.comesTo}>
        With everything else, it comes to <b>{total}</b>
        {taxBasisPoints ? " with tax" : ""}.
      </p>
      <Problem>{error}</Problem>
      <PartActs>
        <Button type="submit" look="main" disabled={busy}>
          Mark accepted
        </Button>
      </PartActs>
    </form>
  );
}

/** Where the yes ended up, for an estimate that left something open. */
export function WhatWasAgreed({ sheet }: { sheet: EstimateSheet }) {
  const { agreed, lines, currency, taxBasisPoints } = sheet;
  if (!agreed || !leavesAChoice(sheet)) return null;
  const words = new Map(lines.map((line) => [line.id, line.description]));
  const left = lines.filter((line) => line.optional && !agreed.lines.some(({ lineId }) => lineId === line.id));
  return (
    <>
      <dl className={s.agreed}>
        {agreed.lines.map(({ lineId, minutes, amountCents }) => (
          <div key={lineId}>
            <dt>
              {words.get(lineId)}
              {minutes === null ? null : `, ${formatMinutes(minutes)}`}
            </dt>
            <dd>{formatMoney(amountCents, currency)}</dd>
          </div>
        ))}
        {taxBasisPoints ? (
          <div>
            <dt>Tax at {taxBasisPoints / 100}%</dt>
            <dd>{formatMoney(agreed.taxCents, currency)}</dd>
          </div>
        ) : null}
      </dl>
      {left.length ? <p>They left {LIST.format(left.map((line) => line.description))}.</p> : null}
    </>
  );
}

const LIST = new Intl.ListFormat("en-US");
