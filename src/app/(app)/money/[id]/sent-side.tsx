"use client";

import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { formatMoney } from "@/domain/money";
import type { InvoiceDocument } from "@/server/document";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { TextField } from "@/ui/field";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { cancel, clientLink, closeClientLinks } from "../actions";
import { CopyLink } from "@/ui/copy-link";
import { CreditInvoice } from "./credit-form";
import styles from "./invoice.module.css";

/** What can still be done with an invoice that went out. */
export function SentSide({ invoice, clientId }: { invoice: InvoiceDocument; clientId: string }) {
  return (
    <>
      <a href={`/money/${invoice.id}/pdf`} download>
        Download the PDF
      </a>
      <ClientLinks clientId={clientId} name={invoice.to.name} />
      {invoice.voidReason ? <p>Voided: {invoice.voidReason}</p> : null}
      {invoice.creditFor ? (
        <Link href={`/money/${invoice.creditFor.id}` as Route}>See {invoice.creditFor.number}</Link>
      ) : null}
      {invoice.credits.map(({ id, number }) => (
        <Link key={id} href={`/money/${id}` as Route}>
          See credit {number}
        </Link>
      ))}
      {invoice.status === "void" ? null : <TakeBack invoice={invoice} />}
    </>
  );
}

/** The ways to undo it: a credit takes money off and keeps the invoice, a void cancels it whole. */
function TakeBack({ invoice }: { invoice: InvoiceDocument }) {
  const { kind, creditedCents, totalCents, payments, credits } = invoice;
  if (kind === "credit") return <VoidInvoice invoice={invoice} />;
  return (
    <>
      {creditedCents < totalCents ? <CreditInvoice invoice={invoice} /> : null}
      {payments.length || credits.length ? null : <VoidInvoice invoice={invoice} />}
    </>
  );
}

function ClientLinks({ clientId, name }: { clientId: string; name: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const { run, busy, error } = useAction();
  return (
    <>
      <div>
        <Button look="text" disabled={busy} onClick={() => run(() => clientLink(clientId), setUrl)}>
          Get a link for {name}
        </Button>
        <Problem>{error}</Problem>
      </div>
      <Dialog
        open={url !== null}
        onClose={() => {
          setUrl(null);
          setClosed(false);
        }}
        title={`A link for ${name}`}
      >
        <div className={styles.form}>
          {closed ? (
            <p>Every link {name} had is turned off. Get a new one when you need it.</p>
          ) : (
            <>
              <p>Anyone with this link can see and pay what you have sent {name}. It works for a year.</p>
              <CopyLink url={url ?? ""} />
              <Button
                look="text"
                disabled={busy}
                onClick={() =>
                  run(
                    () => closeClientLinks(clientId),
                    () => setClosed(true),
                  )
                }
              >
                Sent one to the wrong person? Turn off every link
              </Button>
            </>
          )}
        </div>
      </Dialog>
    </>
  );
}

function VoidInvoice({ invoice }: { invoice: InvoiceDocument }) {
  const credit = invoice.kind === "credit";
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { run, busy, error } = useAction();
  return (
    <div>
      <Button look="text" onClick={() => setOpen(true)}>
        Void this {credit ? "credit" : "invoice"}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Void ${invoice.number}?`}>
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            run(
              () => cancel({ id: invoice.id, reason }),
              () => setOpen(false),
            );
          }}
        >
          <p>
            {credit
              ? `${formatMoney(invoice.totalCents, invoice.currency)} goes back on ${invoice.creditFor?.number}.`
              : `${invoice.to.name} no longer owes it, and its time goes back to not billed.`}{" "}
            The number stays used. This can&apos;t be undone.
          </p>
          <TextField label="Why" value={reason} onChange={(event) => setReason(event.target.value)} autoFocus />
          <Problem>{error}</Problem>
          <Button look="main" type="submit" disabled={busy}>
            Void it
          </Button>
        </form>
      </Dialog>
    </div>
  );
}
