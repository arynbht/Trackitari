import type { EstimateLine, EstimateSheet } from "@/data/estimate-sheet";
import { aboutOptional } from "@/domain/estimate-paper";
import { formatRange, type Ends } from "@/domain/money";
import { formatDate } from "@/domain/time";
import paper from "../invoice-sheet.module.css";
import { hoursOf, priceOf } from "./estimate-words";
import s from "./estimates.module.css";

/** The estimate as the client reads it. It is paper, so it stays white at night. */
export function EstimatePaper({ sheet }: { sheet: EstimateSheet }) {
  const { number, from, to, issueDate, validUntil, title, lines, currency, note } = sheet;
  const optional = lines.filter((line) => line.optional);
  return (
    <article className={paper.sheet} data-look="light" aria-label={`Estimate ${number}`}>
      <header className={paper.head}>
        <address>
          <b>{from.name}</b>
          {from.address}
        </address>
        <address>
          <b>For {to.name}</b>
          {to.address}
        </address>
        <dl>
          <div>
            <dt>Estimate</dt>
            <dd>{number}</dd>
          </div>
          <div>
            <dt>Dated</dt>
            <dd>{formatDate(issueDate, "full")}</dd>
          </div>
        </dl>
      </header>
      <h2 className={s.jobTitle}>{title}</h2>
      <Lines lines={lines.filter((line) => !line.optional)} currency={currency} />
      <Totals sheet={sheet} />
      {optional.length ? (
        <section className={s.apart}>
          <h3>Optional</h3>
          <p className={s.quiet}>{aboutOptional(sheet)}</p>
          <Lines lines={optional} currency={currency} />
        </section>
      ) : null}
      {note ? <p className={paper.note}>{note}</p> : null}
      {validUntil ? <p className={s.holds}>This estimate holds until {formatDate(validUntil, "full")}.</p> : null}
    </article>
  );
}

function Lines({ lines, currency }: { lines: EstimateLine[]; currency: string }) {
  const ranged = lines.some((line) => line.toAmountCents !== null);
  return (
    <ul className={s.words} data-ranged={ranged || undefined}>
      {lines.map((line) => (
        <li key={line.id}>
          <span>{line.description}</span>
          <span className={s.quiet}>{hoursOf(line, currency)}</span>
          <span>{priceOf(line, currency)}</span>
        </li>
      ))}
    </ul>
  );
}

function Totals({ sheet }: { sheet: EstimateSheet }) {
  const { taxBasisPoints, netCents, netToCents, taxCents, taxToCents, totalCents, totalToCents, currency } = sheet;
  const row = (name: string, ends: Ends, className?: string) => (
    <div className={className}>
      <dt>{name}</dt>
      <dd>{formatRange(ends, currency)}</dd>
    </div>
  );
  return (
    <dl className={`${paper.totals} ${totalCents === totalToCents ? "" : s.ranged}`}>
      {taxBasisPoints ? row("Subtotal", { from: netCents, to: netToCents }) : null}
      {taxBasisPoints ? row(`Tax at ${taxBasisPoints / 100}%`, { from: taxCents, to: taxToCents }) : null}
      {row("Total", { from: totalCents, to: totalToCents }, paper.total)}
    </dl>
  );
}
