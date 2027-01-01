import { useState } from "react";
import type { InvoiceSheet, SheetPayment } from "@/data/invoice-sheet";
import { formatMoney } from "@/domain/money";
import { formatDate } from "@/domain/time";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Problem } from "@/ui/notice";
import { PartActs } from "@/ui/part";
import { useAction } from "@/ui/use-action";
import { cancel, savePdf, takeOffPayment, writeEmail } from "./invoice-actions";
import s from "./invoice-steps.module.css";
import { PaymentDialog } from "./payment-dialog";

type Props = { sheet: InvoiceSheet; email: string; writtenOn: string | null; today: string };

/** What is done with an invoice, in the order it is done. A canceled one has nothing left to do. */
export function InvoiceSteps({ sheet, email, writtenOn, today }: Props) {
  if (sheet.state === "canceled") return null;
  return (
    <>
      <ol className={s.steps}>
        <PdfStep sheet={sheet} />
        <EmailStep sheet={sheet} email={email} writtenOn={writtenOn} />
        <MoneyStep sheet={sheet} today={today} />
      </ol>
      {sheet.state !== "draft" && sheet.payments.length === 0 ? <CancelInvoice sheet={sheet} /> : null}
    </>
  );
}

function PdfStep({ sheet: { id, number, state } }: { sheet: InvoiceSheet }) {
  const [savedTo, setSavedTo] = useState<string | null>(null);
  const { run, busy, error } = useAction();
  const draft = state === "draft";
  return (
    <li>
      <h2>Save it as a PDF</h2>
      <p>
        {draft
          ? `It gets number ${number} and today’s date, and everything on it counts as billed.`
          : `It has number ${number}. Saving it again gives you the same invoice.`}
      </p>
      <Button
        look={draft ? "main" : "second"}
        disabled={busy}
        onClick={() => {
          setSavedTo(null);
          run(() => savePdf(id), setSavedTo);
        }}
      >
        Save the PDF
      </Button>
      <p role="status">{savedTo ? `Saved to ${savedTo}` : null}</p>
      <Problem>{error}</Problem>
    </li>
  );
}

function EmailStep({ sheet, email, writtenOn }: Omit<Props, "today">) {
  const [opened, setOpened] = useState(false);
  const { run, busy, error } = useAction();
  return (
    <li>
      <h2>Email it</h2>
      <p>Your own email opens with the words written. You add the PDF and press send.</p>
      {sheet.state === "draft" ? (
        <p>Save the PDF first, so the email can name its number.</p>
      ) : (
        <>
          {email ? null : <p>{sheet.to.name} has no email address here, so fill in To yourself.</p>}
          <Button
            disabled={busy}
            onClick={() =>
              run(
                () => writeEmail({ sheet, email }),
                () => setOpened(true),
              )
            }
          >
            Write the email
          </Button>
          <p role="status">{opened ? "Add the PDF to it before you send it." : null}</p>
          {writtenOn ? <p>You last wrote it on {formatDate(writtenOn, "full")}.</p> : null}
          <Problem>{error}</Problem>
        </>
      )}
    </li>
  );
}

const MONEY_SAYS: Record<InvoiceSheet["state"], string> = {
  draft: "Once it has been sent, you can mark it paid here.",
  due: "Look in your bank account, then say so here.",
  late: "Look in your bank account, then say so here.",
  paid: "All of it has arrived.",
  canceled: "",
};

function MoneyStep({ sheet, today }: { sheet: InvoiceSheet; today: string }) {
  const [paying, setPaying] = useState(false);
  const { state, payments } = sheet;
  return (
    <li>
      <h2>When the money arrives</h2>
      <p>{MONEY_SAYS[state]}</p>
      <Payments sheet={sheet} payments={payments} />
      {state === "due" || state === "late" ? <Button onClick={() => setPaying(true)}>Mark it paid</Button> : null}
      <PaymentDialog sheet={sheet} today={today} open={paying} onClose={() => setPaying(false)} />
    </li>
  );
}

function Payments({ sheet, payments }: { sheet: InvoiceSheet; payments: SheetPayment[] }) {
  const { run, busy, error } = useAction();
  if (!payments.length) return null;
  return (
    <>
      <ul className={s.payments}>
        {payments.map(({ id, amountCents, receivedOn }) => {
          const what = `${formatMoney(amountCents, sheet.currency)} on ${formatDate(receivedOn, "full")}`;
          return (
            <li key={id}>
              <span>{what}</span>
              <Button
                look="text"
                aria-label={`Take it off: ${what}`}
                disabled={busy}
                onClick={() => run(() => takeOffPayment({ invoiceId: sheet.id, paymentId: id }))}
              >
                Take it off
              </Button>
            </li>
          );
        })}
      </ul>
      <Problem>{error}</Problem>
    </>
  );
}

function CancelInvoice({ sheet: { id, number } }: { sheet: InvoiceSheet }) {
  const [asking, setAsking] = useState(false);
  const { run, busy, error } = useAction();
  const close = () => setAsking(false);
  return (
    <>
      <Button look="text" onClick={() => setAsking(true)}>
        Cancel this invoice
      </Button>
      <Dialog open={asking} onClose={close} title={`Cancel invoice ${number}?`}>
        <p>Its hours and expenses can be billed again, and number {number} stays used.</p>
        <Problem>{error}</Problem>
        <PartActs>
          <Button look="main" disabled={busy} onClick={() => run(() => cancel(id), close)}>
            Cancel the invoice
          </Button>
          <Button onClick={close}>Keep it</Button>
        </PartActs>
      </Dialog>
    </>
  );
}
