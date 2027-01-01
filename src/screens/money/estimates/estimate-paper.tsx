import type { EstimateLine, EstimateSheet } from "@/data/estimate-sheet";
import { formatMoney } from "@/domain/money";
import { formatDate, formatMinutes } from "@/domain/time";
import paper from "../invoice-sheet.module.css";
import s from "./estimates.module.css";

const hoursOf = ({ minutes, rateCents }: EstimateLine, currency: string) =>
  minutes === null ? "" : `${formatMinutes(minutes)} at ${formatMoney(rateCents ?? 0, currency)}`;

/** The estimate as the client reads it. It is paper, so it stays white at night. */
export function EstimatePaper({ sheet }: { sheet: EstimateSheet }) {
  const { number, from, to, issueDate, validUntil, title, lines, totalCents, currency, note } = sheet;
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
      <ul className={s.words}>
        {lines.map((line) => (
          <li key={line.id}>
            <span>{line.description}</span>
            <span className={s.quiet}>{hoursOf(line, currency)}</span>
            <span>{formatMoney(line.amountCents, currency)}</span>
          </li>
        ))}
      </ul>
      <dl className={paper.totals}>
        <div className={paper.total}>
          <dt>Total</dt>
          <dd>{formatMoney(totalCents, currency)}</dd>
        </div>
      </dl>
      {note ? <p className={paper.note}>{note}</p> : null}
      {validUntil ? <p className={s.holds}>This estimate holds until {formatDate(validUntil, "full")}.</p> : null}
    </article>
  );
}
