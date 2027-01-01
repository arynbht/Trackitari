import { useMemo, useState } from "react";
import type { InvoiceSheet as Sheet } from "@/data/invoice-sheet";
import type { ToRemind } from "@/data/reminders";
import { formatMoney } from "@/domain/money";
import { daysBetween } from "@/domain/time";
import { useLoad } from "@/ui/app";
import { Button } from "@/ui/button";
import { Problem } from "@/ui/notice";
import { PageTop } from "@/ui/page-top";
import { Unread } from "@/ui/unread";
import { DeleteDraftDialog, TermsDialog } from "./draft-dialogs";
import { loadInvoicePage, type DepositOnPage } from "./invoice-actions";
import { InvoiceSheet, longDay } from "./invoice-sheet";
import { InvoiceSteps } from "./invoice-steps";
import s from "./invoice-sheet.module.css";
import { NotThere } from "./sheet-steps";

export function InvoiceScreen({ id }: { id: string }) {
  const load = useMemo(() => loadInvoicePage(id), [id]);
  const { data, problem } = useLoad(load);
  if (!data) return <Unread here="/money" problem={problem} />;
  const { sheet, ...page } = data;
  if (!sheet) return <NotThere title="That invoice isn't here.">It may be a draft that was deleted.</NotThere>;
  return <Invoice sheet={sheet} {...page} problem={problem} />;
}

type InvoiceProps = {
  sheet: Sheet;
  email: string;
  writtenOn: string | null;
  remind: ToRemind | null;
  deposit: DepositOnPage;
  today: string;
  problem: string | null;
};

function Invoice({ sheet, problem, ...page }: InvoiceProps) {
  const [changing, setChanging] = useState(false);
  const draft = sheet.state === "draft";
  return (
    <main>
      <PageTop
        here="/money"
        title={`${formatMoney(sheet.totalCents, sheet.currency)} to ${sheet.to.name},`}
        attention={standing(sheet, page.today)}
      />
      <Problem>{problem}</Problem>
      <div className={s.bill}>
        <InvoiceSheet sheet={sheet} editing={draft && changing} onDone={() => setChanging(false)} />
        <div className={s.steps}>
          {/* Put away while the lines are changing, so nothing typed is left off the PDF. */}
          {draft && changing ? null : <InvoiceSteps sheet={sheet} {...page} />}
          {draft ? <DraftSteps sheet={sheet} changing={changing} onChange={() => setChanging(true)} /> : null}
        </div>
      </div>
    </main>
  );
}

/** The rest of the headline: where this invoice's money is. */
function standing({ state, dueDate, payments, balanceCents, currency }: Sheet, today: string): string {
  if (state === "draft") return "ready to send.";
  if (state === "canceled") return "canceled.";
  if (balanceCents < 0) return `with ${formatMoney(-balanceCents, currency)} to give back.`;
  if (state === "credited") return "credited in full.";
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
