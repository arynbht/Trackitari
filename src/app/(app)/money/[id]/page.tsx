import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { asUser } from "@/db/client";
import { eventsFrom } from "@/domain/history";
import { formatMoney } from "@/domain/money";
import { daysBetween, formatDate, localDate } from "@/domain/time";
import { now } from "@/server/clock";
import { invoiceForMember, type InvoiceDocument } from "@/server/document";
import { historyOf } from "@/server/history";
import { pricesToBill } from "@/server/invoices-prices";
import { requireMember } from "@/server/member";
import { InvoiceSheet } from "@/ui/invoice-sheet";
import { PageTop } from "@/ui/page-top";
import { lateness, paidTooMuch } from "../words";
import { AddLine, LineActions } from "./draft-lines";
import { DraftSide } from "./draft-side";
import { History } from "./history";
import styles from "./invoice.module.css";
import { MainAction } from "./main-action";
import { SentSide } from "./sent-side";

const load = cache(async (id: string) => {
  const member = await requireMember();
  if (!member.canManage || !z.uuid().safeParse(id).success) notFound();
  const found = await asUser(member.userId, async (tx) => {
    const invoice = await invoiceForMember(tx, member, id);
    if (!invoice) return null;
    const { status, kind } = invoice.document;
    if (status === "draft") {
      return { ...invoice, history: [], prices: await pricesToBill(tx, member, invoice.client.id) };
    }
    const events = eventsFrom(await historyOf(tx, member, id));
    // A credit is made and sent in one go, so it never was a draft to anyone.
    const history = kind === "credit" ? events.filter((event) => event.kind !== "draft_made") : events;
    return { ...invoice, history, prices: [] };
  });
  return found ? { member, ...found } : notFound();
});

export async function generateMetadata({ params }: PageProps<"/money/[id]">): Promise<Metadata> {
  const { document } = await load((await params).id);
  return { title: document.number ?? `Draft for ${document.to.name}` };
}

export default async function InvoicePage({ params }: PageProps<"/money/[id]">) {
  const { member, document, client, history, prices } = await load((await params).id);
  const today = localDate(now(), member.timezone);
  const draft = document.status === "draft";
  return (
    <main>
      <PageTop
        here="/money"
        {...headline(document, today)}
        action={<MainAction invoice={document} clientEmail={client.email} today={today} />}
      />
      <div className={styles.columns}>
        <InvoiceSheet
          invoice={document}
          color={client.color}
          lineAction={draft ? (line) => <LineActions invoiceId={document.id} line={line} /> : undefined}
        >
          {draft ? <AddLine invoiceId={document.id} /> : null}
        </InvoiceSheet>
        <aside className={styles.side}>
          <Link href={"/money" as Route}>All invoices</Link>
          {draft ? (
            <DraftSide invoice={document} clientId={client.id} prices={prices} />
          ) : (
            <SentSide invoice={document} clientId={client.id} />
          )}
        </aside>
      </div>
      {draft ? null : <History events={history} currency={document.currency} />}
    </main>
  );
}

function headline(invoice: InvoiceDocument, today: string): { title: string; attention?: string } {
  const money = (cents: number) => formatMoney(cents, invoice.currency);
  const { status, to, number, balanceCents, totalCents, dueDate } = invoice;
  switch (status) {
    case "draft":
      return { title: `${money(totalCents)} for ${to.name},`, attention: "not sent yet." };
    case "sent":
      return { title: `${to.name} owes ${money(balanceCents)} by ${formatDate(dueDate)}.` };
    case "overdue":
      return {
        title: `${to.name} owes ${money(balanceCents)},`,
        attention: `${lateness(daysBetween(dueDate, today))}.`,
      };
    case "paid":
      return settled(invoice, money);
    case "credit":
      return { title: `${money(totalCents)} off ${invoice.creditFor?.number} for ${to.name}.` };
    case "void":
      return invoice.paidCents > 0
        ? { title: `${number} is void,`, attention: `but ${money(invoice.paidCents)} was paid on it. Pay it back.` }
        : {
            title:
              invoice.kind === "credit"
                ? `${number} is void. It takes nothing off.`
                : `${number} is void. Nobody owes it.`,
          };
  }
}

function settled(invoice: InvoiceDocument, money: (cents: number) => string) {
  const { to, number, creditedCents, totalCents } = invoice;
  const back = paidTooMuch(invoice);
  if (back)
    return { title: `${to.name} paid ${number},`, attention: `${money(back)} more than they owe. Pay it back.` };
  if (creditedCents === totalCents) return { title: `${number} was credited in full. Nobody owes it.` };
  return { title: `${to.name} paid ${number} in full.` };
}
