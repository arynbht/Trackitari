import { useMemo, useState } from "react";
import type { CreditSheet } from "@/data/credits";
import { formatMoney } from "@/domain/money";
import { useLoad } from "@/ui/app";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Link } from "@/ui/link";
import { Problem } from "@/ui/notice";
import { PageTop } from "@/ui/page-top";
import { PartActs } from "@/ui/part";
import { Unread } from "@/ui/unread";
import { useAction } from "@/ui/use-action";
import { loadCreditPage, saveCreditPdf, takeBackCredit, writeCreditEmail } from "./credit-actions";
import { InvoiceSheet } from "./invoice-sheet";
import s from "./invoice-sheet.module.css";
import steps from "./invoice-steps.module.css";
import { EmailStep, NotThere, SavePdf } from "./sheet-steps";

export function CreditScreen({ id }: { id: string }) {
  const load = useMemo(() => loadCreditPage(id), [id]);
  const { data, problem } = useLoad(load);
  if (!data) return <Unread here="/money" problem={problem} />;
  const { sheet, email, writtenOn } = data;
  if (!sheet) return <NotThere title="That credit isn't here.">Its address may be wrong.</NotThere>;
  const { creditFor, printedNumber, totalCents, currency, to, state } = sheet;
  const canceled = state === "canceled";
  return (
    <main>
      <PageTop
        here="/money"
        title={
          canceled ? `Credit ${printedNumber} was canceled,` : `${formatMoney(totalCents, currency)} for ${to.name},`
        }
        attention={canceled ? "so it takes nothing off." : `taken off invoice ${creditFor.printedNumber}.`}
      />
      <Problem>{problem}</Problem>
      <div className={s.bill}>
        <InvoiceSheet sheet={sheet} editing={false} onDone={() => undefined} />
        <div className={s.steps}>
          {canceled ? null : (
            <ol className={steps.steps}>
              <SavePdf save={() => saveCreditPdf(id)}>It has number {printedNumber}.</SavePdf>
              <EmailStep
                clientName={to.name}
                email={email}
                writtenOn={writtenOn}
                write={() => writeCreditEmail({ sheet, email })}
              />
            </ol>
          )}
          <Link href={`/money/${creditFor.id}`} className={s.back}>
            See invoice {creditFor.printedNumber}
          </Link>
          {canceled ? null : <CancelCredit sheet={sheet} />}
        </div>
      </div>
    </main>
  );
}

function CancelCredit({ sheet: { id, printedNumber, totalCents, currency, creditFor } }: { sheet: CreditSheet }) {
  const [asking, setAsking] = useState(false);
  const { run, busy, error } = useAction();
  const close = () => setAsking(false);
  return (
    <>
      <Button look="text" onClick={() => setAsking(true)}>
        Cancel this credit
      </Button>
      <Dialog open={asking} onClose={close} title={`Cancel credit ${printedNumber}?`}>
        <p>
          {`${formatMoney(totalCents, currency)} goes back on invoice ${creditFor.printedNumber}, and number ${printedNumber} stays used.`}
        </p>
        <Problem>{error}</Problem>
        <PartActs>
          <Button look="main" disabled={busy} onClick={() => run(() => takeBackCredit(id), close)}>
            Cancel the credit
          </Button>
          <Button onClick={close}>Keep it</Button>
        </PartActs>
      </Dialog>
    </>
  );
}
