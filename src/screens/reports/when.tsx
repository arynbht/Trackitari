import { useState } from "react";
import { PERIODS } from "@/domain/period";
import type { ReportPage } from "@/domain/report-pages";
import { PERIOD_LABELS, spanFrom, spanQuery, type Span } from "@/domain/span";
import { Button } from "@/ui/button";
import { TextField } from "@/ui/field";
import { Link } from "@/ui/link";
import { Problem } from "@/ui/notice";
import { go } from "@/ui/route";
import s from "./when.module.css";

type Props = {
  path: ReportPage;
  span: Span;
  /** What else the address says, kept when the time changes. */
  keep?: Record<string, string>;
};

/** Chooses the time a report is about: a period by name, or any two days. */
export function When({ path, span, keep = {} }: Props) {
  const addressOf = (when: string) =>
    `${path}?${[when, new URLSearchParams(keep).toString()].filter(Boolean).join("&")}`;
  return (
    <div className={s.when}>
      <nav aria-label="Period">
        {PERIODS.map((name) => (
          <Link key={name} href={addressOf(`period=${name}`)} aria-current={name === span.period || undefined}>
            {PERIOD_LABELS[name]}
          </Link>
        ))}
      </nav>
      <details open={span.period === "chosen"}>
        <summary>Other days</summary>
        <OtherDays key={`${span.from} ${span.to}`} span={span} onChoose={(days) => go(addressOf(spanQuery(days)))} />
      </details>
    </div>
  );
}

function OtherDays({ span, onChoose }: { span: Span; onChoose: (days: Span) => void }) {
  const [from, setFrom] = useState(span.from);
  const [to, setTo] = useState(span.to);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const days = spanFrom({ from, to }, span.to);
        if (days.period === "chosen") onChoose(days);
        else setError("Choose a first and a last day, in that order and at most three years apart.");
      }}
    >
      <TextField label="First day" type="date" required value={from} onChange={(e) => setFrom(e.target.value)} />
      <TextField label="Last day" type="date" required value={to} onChange={(e) => setTo(e.target.value)} />
      <Button type="submit">Show these days</Button>
      <Problem>{error}</Problem>
    </form>
  );
}
