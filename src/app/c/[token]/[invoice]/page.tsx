import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { formatMoney } from "@/domain/money";
import { daysBetween, formatDate, localDate } from "@/domain/time";
import { clientInvoice } from "@/server/client-page";
import { now } from "@/server/clock";
import type { InvoiceDocument } from "@/server/document";
import { env } from "@/server/env";
import { takesCards } from "@/server/stripe";
import { InvoiceSheet } from "@/ui/invoice-sheet";
import { ClientTop } from "../client-top";
import styles from "../client.module.css";
import { DeadLink } from "../dead-link";
import { payInvoice } from "./actions";
import { PayButton } from "./pay-button";

const load = cache(async (token: string, id: string) => {
  if (!z.uuid().safeParse(id).success) notFound();
  return clientInvoice(token, id);
});

export async function generateMetadata({ params }: PageProps<"/c/[token]/[invoice]">): Promise<Metadata> {
  const { token, invoice } = await params;
  const found = await load(token, invoice);
  return { title: { absolute: found ? `${found.invoice.number} from ${found.owner.workspaceName}` : "Not found" } };
}

export default async function ClientInvoicePage({ params, searchParams }: PageProps<"/c/[token]/[invoice]">) {
  const { token, invoice: id } = await params;
  const found = await load(token, id);
  if (!found) return <DeadLink />;
  const { owner, invoice } = found;
  const justPaid = "paid" in (await searchParams);
  const canPay = open(invoice) && takesCards(owner.workspaceId);
  return (
    <main>
      <ClientTop from={owner.workspaceName} to={owner.clientName} {...headline(invoice)}>
        {canPay ? (
          <form className={styles.pay} action={payInvoice.bind(null, token, id)}>
            <PayButton>Pay {formatMoney(invoice.balanceCents, invoice.currency)}</PayButton>
            <small>{env.demo ? "Sample page: this pays with pretend money." : "By card, on Stripe's own page."}</small>
          </form>
        ) : null}
      </ClientTop>
      {justPaid ? (
        <p role="status" className={styles.thanks}>
          {open(invoice)
            ? "Thank you. Your payment shows here as soon as your bank confirms it."
            : "Thank you. This invoice is paid."}
        </p>
      ) : null}
      <div className={styles.document}>
        <InvoiceSheet invoice={invoice} />
        <nav className={styles.links}>
          <Link href={`/c/${token}` as Route}>All your invoices</Link>
          <a href={`/c/${token}/${id}/pdf`} download>
            Download the PDF
          </a>
        </nav>
      </div>
    </main>
  );
}

const open = ({ status }: InvoiceDocument) => status === "sent" || status === "overdue";

function headline(invoice: InvoiceDocument) {
  const { status, number, balanceCents, currency, dueDate, totalCents } = invoice;
  if (status === "void") return { title: `${number} was canceled. You don't owe it.` };
  if (status === "paid") return { title: `${number} is paid, ${formatMoney(totalCents, currency)} in all.` };
  const title = `${formatMoney(balanceCents, currency)} is due ${formatDate(dueDate, "long")}`;
  const late = daysBetween(dueDate, localDate(now(), "UTC"));
  if (late <= 0) return { title: `${title}.` };
  return {
    title: `${formatMoney(balanceCents, currency)} was due ${formatDate(dueDate, "long")},`,
    attention: `${late} ${late === 1 ? "day" : "days"} ago.`,
  };
}
