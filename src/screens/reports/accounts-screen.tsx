import { useCallback, useState } from "react";
import type { Tx } from "@/data/db";
import type { Me } from "@/data/me";
import { accountsRows } from "@/data/reports/accounts";
import { saySpan, spanFrom, type Span } from "@/domain/span";
import { localDate } from "@/domain/time";
import { useLoad } from "@/ui/app";
import { Button } from "@/ui/button";
import { Problem } from "@/ui/notice";
import { Unread } from "@/ui/unread";
import { useAction } from "@/ui/use-action";
import { ReportFrame } from "./report-frame";
import s from "./reports.module.css";
import { saveAccounts } from "./save";
import { When } from "./when";

async function load(tx: Tx, me: Me, now: Date, params: URLSearchParams) {
  const today = localDate(now, me.timezone);
  const span = spanFrom({ period: "this-year", ...Object.fromEntries(params) }, today);
  const rows = await accountsRows(tx, span, today);
  const count = (type: string) => rows.filter((row) => row.Type === type).length;
  return { span, invoices: count("Invoice"), payments: count("Payment") };
}

const many = (count: number, what: string) => `${count} ${count === 1 ? what : `${what}s`}`;

/** Every invoice and payment of a chosen time, as one file for whoever does the books. */
export function AccountsScreen({ params }: { params: URLSearchParams }) {
  const { data, problem } = useLoad(useCallback((tx: Tx, me: Me, now: Date) => load(tx, me, now, params), [params]));
  if (!data) return <Unread here="/reports" problem={problem} />;
  const { span, invoices, payments } = data;
  const when = saySpan(span);
  const nothing = invoices + payments === 0;
  return (
    <ReportFrame
      here="/reports/accounts"
      title={
        nothing
          ? `No invoices or payments ${when}.`
          : `${many(invoices, "invoice")} and ${many(payments, "payment")} ${when}.`
      }
      problem={problem}
    >
      <div className={s.accounts}>
        <When path="/reports/accounts" span={span} />
        <SaveFile key={`${span.from} ${span.to}`} span={span} disabled={nothing} />
        <div>
          <h2>What is in the file</h2>
          <ul className={s.notes}>
            <li>It is a CSV file, for a spreadsheet or for the import of an accounting program.</li>
            <li>Invoices go by the day on them, with the amount before tax, the tax and the total.</li>
            <li>Payments go by the day they arrived, each with the number of its invoice.</li>
            <li>A canceled invoice keeps its number and comes to nothing. Drafts are left out.</li>
          </ul>
        </div>
      </div>
    </ReportFrame>
  );
}

function SaveFile({ span, disabled }: { span: Span; disabled: boolean }) {
  const [savedTo, setSavedTo] = useState<string | null>(null);
  const { run, busy, error } = useAction();
  return (
    <div>
      <Button
        look="main"
        disabled={busy || disabled}
        onClick={() => {
          setSavedTo(null);
          run(() => saveAccounts(span), setSavedTo);
        }}
      >
        Save the file
      </Button>
      <p role="status">{savedTo ? `Saved to ${savedTo}` : null}</p>
      <Problem>{error}</Problem>
    </div>
  );
}
