import { useState } from "react";
import type { InvoiceSheet } from "@/data/invoice-sheet";
import type { ToRemind } from "@/data/reminders";
import { formatMoney } from "@/domain/money";
import { howItCame } from "@/domain/paid-by";
import { formatDate } from "@/domain/time";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Link } from "@/ui/link";
import { Problem } from "@/ui/notice";
import { PartActs } from "@/ui/part";
import { useAction } from "@/ui/use-action";
import { CreditDialog, leftToCredit } from "./credit-dialog";
import { cancel, savePdf, takeOffGivenBack, takeOffPayment, writeEmail, type Beside } from "./invoice-actions";
import sheetStyles from "./invoice-sheet.module.css";
import s from "./invoice-steps.module.css";
import { GiveBackDialog, PaymentDialog } from "./payment-dialog";
import { writeReminder } from "./reminder-actions";
import { lastWritten, owesWords, writeLabel } from "./reminder-words";
import { EmailStep, SavePdf } from "./sheet-steps";

type Props = {
  sheet: InvoiceSheet;
  email: string;
  writtenOn: string | null;
  /** When it is nearly due or late. */
  remind: ToRemind | null;
  beside: Beside;
  today: string;
};

/** What is done with an invoice, in the order it is done. A canceled one has nothing left to do. */
export function InvoiceSteps({ sheet, email, writtenOn, remind, beside, today }: Props) {
  const { id, printedNumber, state } = sheet;
  if (state === "canceled") return null;
  const draft = state === "draft";
  return (
    <>
      <ol className={s.steps}>
        <SavePdf save={() => savePdf(id)} first={draft}>
          {draft
            ? `It gets number ${printedNumber} and today’s date, and everything on it counts as billed.`
            : `It has number ${printedNumber}. Saving it again gives you the same invoice.`}
          {beside.depositLeft ? ` ${depositSays(beside.depositLeft)}` : null}
          {beside.otherTax ? ` ${taxSays(beside.otherTax)}` : null}
        </SavePdf>
        <EmailStep
          clientName={sheet.to.name}
          email={email}
          writtenOn={writtenOn}
          write={draft ? null : () => writeEmail({ sheet, email })}
        />
        <MoneyStep sheet={sheet} today={today} />
        {remind ? <RemindStep invoice={remind} today={today} /> : null}
      </ol>
      {draft ? null : <TakeOff sheet={sheet} offDraft={beside.offDraft} />}
    </>
  );
}

const depositSays = ({ printedNumber, credited, estimate }: NonNullable<Beside["depositLeft"]>) =>
  credited === "part"
    ? `The deposit on invoice ${printedNumber} has a credit, so it isn’t taken off here. Add a line for what is left of it first.`
    : `The deposit on invoice ${printedNumber} isn’t taken off yet. If this is the last bill for estimate ${estimate}, open that estimate and take it off first.`;

const taxSays = ({ number, taxBasisPoints }: NonNullable<Beside["otherTax"]>) =>
  `Estimate ${number} was agreed with tax at ${taxBasisPoints / 100}%, and this draft has another tax or none.`;

const MONEY_SAYS: Record<InvoiceSheet["state"], string> = {
  draft: "Once it has been sent, you can mark it paid here.",
  due: "Look in your bank account, then say so here.",
  late: "Look in your bank account, then say so here.",
  paid: "All of it has arrived.",
  credited: "All of it is credited, so nothing is owed.",
  canceled: "",
};

function moneySays({ state, balanceCents, currency, to }: InvoiceSheet): string {
  if (balanceCents >= 0) return MONEY_SAYS[state];
  const over = formatMoney(-balanceCents, currency);
  return `${to.name} has paid ${over} more than they owe. Send it back from your own bank, then write it down here.`;
}

function MoneyStep({ sheet, today }: { sheet: InvoiceSheet; today: string }) {
  const [asking, setAsking] = useState<"came" | "went" | null>(null);
  const { state, balanceCents } = sheet;
  const dialog = { sheet, today, onClose: () => setAsking(null) };
  return (
    <li>
      <h2>When the money arrives</h2>
      <p>{moneySays(sheet)}</p>
      <Payments sheet={sheet} />
      {state === "due" || state === "late" ? <Button onClick={() => setAsking("came")}>Mark it paid</Button> : null}
      {balanceCents < 0 ? <Button onClick={() => setAsking("went")}>Write down money given back</Button> : null}
      <PaymentDialog {...dialog} open={asking === "came"} />
      <GiveBackDialog {...dialog} open={asking === "went"} />
    </li>
  );
}

function Payments({ sheet: { id: invoiceId, currency, payments } }: { sheet: InvoiceSheet }) {
  const { run, busy, error } = useAction();
  if (!payments.length) return null;
  return (
    <>
      <ul className={s.payments}>
        {payments.map((payment) => {
          const { id, amountCents, receivedOn } = payment;
          const back = amountCents < 0;
          const sum = formatMoney(Math.abs(amountCents), currency);
          const what = `${sum}${back ? " given back" : ""} on ${formatDate(receivedOn, "full")}`;
          const takeOff = back ? takeOffGivenBack : takeOffPayment;
          return (
            <li key={id}>
              <span>
                {what}
                <small>{howItCame(payment)}</small>
              </span>
              <Button
                look="text"
                aria-label={`Take it off: ${what}`}
                disabled={busy}
                onClick={() => run(() => takeOff({ invoiceId, paymentId: id }))}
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

function RemindStep({ invoice, today }: { invoice: ToRemind; today: string }) {
  const { run, busy, error } = useAction();
  return (
    <li>
      <h2>Remind them</h2>
      <p>
        {owesWords(invoice, today)} {lastWritten(invoice) ?? "Your own email opens with friendly words."}
      </p>
      <Button disabled={busy} onClick={() => run(() => writeReminder(invoice, today))}>
        {writeLabel(invoice)}
      </Button>
      <Problem>{error}</Problem>
    </li>
  );
}

/** Canceling is for an invoice nobody has paid. A credit is for all the others, or for a part. */
function TakeOff({ sheet, offDraft }: { sheet: InvoiceSheet; offDraft: boolean }) {
  const [crediting, setCrediting] = useState(false);
  const { payments, credits, currency } = sheet;
  return (
    <>
      {credits.map((credit) => (
        <Link key={credit.id} href={`/money/credits/${credit.id}`} className={sheetStyles.back}>
          Credit {credit.printedNumber}, {formatMoney(credit.totalCents, currency)}
        </Link>
      ))}
      {leftToCredit(sheet) > 0 ? (
        <Button look="text" onClick={() => setCrediting(true)}>
          Credit this invoice
        </Button>
      ) : null}
      <CreditDialog sheet={sheet} open={crediting} onClose={() => setCrediting(false)} />
      {payments.length + credits.length === 0 ? <CancelInvoice sheet={sheet} offDraft={offDraft} /> : null}
    </>
  );
}

function CancelInvoice({ sheet: { id, printedNumber: number }, offDraft }: { sheet: InvoiceSheet; offDraft: boolean }) {
  const [asking, setAsking] = useState(false);
  const { run, busy, error } = useAction();
  const close = () => setAsking(false);
  return (
    <>
      <Button look="text" onClick={() => setAsking(true)}>
        Cancel this invoice
      </Button>
      <Dialog open={asking} onClose={close} title={`Cancel invoice ${number}?`}>
        <p>
          Its hours, expenses, fixed prices and repeating bills can be billed again. Lines you added yourself don’t come
          back, and number {number} stays used.
        </p>
        {offDraft ? <p>Your draft takes off the deposit billed here. That line goes from the draft too.</p> : null}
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
