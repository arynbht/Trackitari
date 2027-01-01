import { useMemo, useState } from "react";
import type { InvoiceSheet as Sheet } from "@/data/invoice-sheet";
import { formatMoney } from "@/domain/money";
import { daysBetween } from "@/domain/time";
import { useLoad } from "@/ui/app";
import { Button } from "@/ui/button";
import { Link } from "@/ui/link";
import { Empty, Problem } from "@/ui/notice";
import { PageTop } from "@/ui/page-top";
import { Unread } from "@/ui/unread";
import { DeleteDraftDialog, TermsDialog } from "./draft-dialogs";
import { loadInvoicePage } from "./invoice-actions";
import { InvoiceSheet, longDay } from "./invoice-sheet";
import { InvoiceSteps } from "./invoice-steps";
import s from "./invoice-sheet.module.css";

export function InvoiceScreen({ id }: { id: string }) {
  const load = useMemo(() => loadInvoicePage(id), [id]);
  const { data, problem } = useLoad(load);
  if (!data) return <Unread here="/money" problem={problem} />;
  const { sheet, ...page } = data;
  if (!sheet) return <NotThere />;
  return <Invoice sheet={sheet} {...page} problem={problem} />;
}

function NotThere() {
  return (
    <main>
      <PageTop here="/money" title="That invoice isn't here." />
      <div className={s.gone}>
        <Empty
          action={
            <Link href="/money" className={s.back}>
              Back to Money
            </Link>
          }
        >
          It may be a draft that was deleted.
        </Empty>
      </div>
    </main>
  );
}

type InvoiceProps = {
  sheet: Sheet;
  email: string;
  writtenOn: string | null;
  today: string;
  problem: string | null;
};

function Invoice({ sheet, email, writtenOn, today, problem }: InvoiceProps) {
  const [changing, setChanging] = useState(false);
  const draft = sheet.state === "draft";
  return (
    <main>
      <PageTop
        here="/money"
        title={`${formatMoney(sheet.totalCents, sheet.currency)} to ${sheet.to.name},`}
        attention={standing(sheet, today)}
      />
      <Problem>{problem}</Problem>
      <div className={s.bill}>
        <InvoiceSheet sheet={sheet} editing={draft && changing} onDone={() => setChanging(false)} />
        <div className={s.steps}>
          {/* Put away while the lines are changing, so nothing typed is left off the PDF. */}
          {draft && changing ? null : <InvoiceSteps sheet={sheet} email={email} writtenOn={writtenOn} today={today} />}
          {draft ? <DraftSteps sheet={sheet} changing={changing} onChange={() => setChanging(true)} /> : null}
        </div>
      </div>
    </main>
  );
}

/** The rest of the headline: where this invoice's money is. */
function standing({ state, dueDate, payments }: Sheet, today: string): string {
  if (state === "draft") return "ready to send.";
  if (state === "canceled") return "canceled.";
  if (state === "paid") return `paid ${longDay(payments.at(-1)?.receivedOn ?? today)}.`;
  if (state === "due") return dueDate === today ? "due today." : `due ${longDay(dueDate)}.`;
  const late = daysBetween(dueDate, today);
  return `${late} ${late === 1 ? "day" : "days"} late.`;
}

function DraftSteps({ sheet, changing, onChange }: { sheet: Sheet; changing: boolean; onChange: () => void }) {
  const [asking, setAsking] = useState<"terms" | "delete" | null>(null);
  const close = () => setAsking(null);
  if (!changing) {
    return (
      <Button look="text" onClick={onChange}>
        Change the lines
      </Button>
    );
  }
  return (
    <>
      <Button onClick={() => setAsking("terms")}>Days to pay, discount, tax and note</Button>
      <Button look="text" onClick={() => setAsking("delete")}>
        Delete this draft
      </Button>
      <TermsDialog sheet={sheet} open={asking === "terms"} onClose={close} />
      <DeleteDraftDialog sheet={sheet} open={asking === "delete"} onClose={close} />
    </>
  );
}
