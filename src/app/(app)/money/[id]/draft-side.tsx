"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatMoney, parseMoney } from "@/domain/money";
import { daysBetween } from "@/domain/time";
import type { InvoiceDocument } from "@/server/document";
import type { Price } from "@/server/invoices-prices";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { deleteDraft, draft, draftPrice, saveTerms } from "../actions";
import styles from "./invoice.module.css";

const plain = (cents: number) => (cents ? formatMoney(cents).replace("$", "") : "");
/** A typed number, or 0 for an empty box. NaN when it isn't one, which the server answers in words. */
const read = (text: string) => (text.trim() ? Number(text) : 0);

/** What applies to the whole draft: when it's due, a discount, tax and a note. */
export function DraftSide({
  invoice,
  clientId,
  prices,
}: {
  invoice: InvoiceDocument;
  clientId: string;
  prices: Price[];
}) {
  const [days, setDays] = useState(String(daysBetween(invoice.issueDate, invoice.dueDate)));
  const [discount, setDiscount] = useState(plain(invoice.discountCents));
  const [tax, setTax] = useState(invoice.taxBasisPoints ? String(invoice.taxBasisPoints / 100) : "");
  const [note, setNote] = useState(invoice.note);
  const [saved, setSaved] = useState(false);
  const { run, busy, error } = useAction();
  const edit = (set: (text: string) => void) => (event: { target: { value: string } }) => {
    set(event.target.value);
    setSaved(false);
  };
  return (
    <>
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          const terms = {
            id: invoice.id,
            termsDays: read(days),
            discountCents: discount.trim() ? (parseMoney(discount) ?? NaN) : 0,
            taxBasisPoints: Math.round(read(tax) * 100),
            note,
          };
          run(
            () => saveTerms(terms),
            () => setSaved(true),
          );
        }}
      >
        <TextField label="Days to pay" inputMode="numeric" value={days} onChange={edit(setDays)} />
        <div className={styles.pair}>
          <TextField
            label="Discount"
            inputMode="decimal"
            placeholder="0"
            value={discount}
            onChange={edit(setDiscount)}
          />
          <TextField label="Tax, in %" inputMode="decimal" placeholder="0" value={tax} onChange={edit(setTax)} />
        </div>
        <TextField
          label="Note to the client"
          value={note}
          onChange={edit(setNote)}
          hint="It goes on the invoice and in the email."
        />
        <Problem>{error}</Problem>
        <Button type="submit" disabled={busy}>
          {saved ? "Saved" : "Save"}
        </Button>
      </form>
      {prices.map((price) => (
        <AddPrice key={price.projectId} price={price} currency={invoice.currency} />
      ))}
      <BringIn clientId={clientId} />
      <DeleteDraft invoice={invoice} />
    </>
  );
}

/** A fixed price goes on when someone says it is due, not by itself. */
function AddPrice({ price, currency }: { price: Price; currency: string }) {
  const { run, busy, error } = useAction();
  return (
    <div>
      <Button look="text" disabled={busy} onClick={() => run(() => draftPrice(price.projectId))}>
        Add {formatMoney(price.cents, currency)} for {price.projectName}
      </Button>
      <Problem>{error}</Problem>
    </div>
  );
}

function BringIn({ clientId }: { clientId: string }) {
  const { run, busy, error } = useAction();
  return (
    <div>
      <Button look="text" disabled={busy} onClick={() => run(() => draft(clientId))}>
        Bring in new time
      </Button>
      <Problem>{error}</Problem>
    </div>
  );
}

function DeleteDraft({ invoice }: { invoice: InvoiceDocument }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { run, busy, error } = useAction();
  return (
    <div>
      <Button look="text" onClick={() => setOpen(true)}>
        Delete this draft
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Delete this draft?">
        <div className={styles.form}>
          <p>Its time and expenses go back to not billed. Lines you added yourself are gone.</p>
          <Problem>{error}</Problem>
          <Button
            look="main"
            disabled={busy}
            onClick={() =>
              run(
                async () => {
                  router.prefetch("/money");
                  return deleteDraft(invoice.id);
                },
                () => router.replace("/money"),
              )
            }
          >
            Delete the draft
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
