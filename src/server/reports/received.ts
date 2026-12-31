import "server-only";
import { and, desc, eq, gte, lte, ne } from "drizzle-orm";
import type { Db } from "@/db/client";
import { clients, invoices, payments } from "@/db/schema";
import { formatMoney } from "@/domain/money";
import type { Sheet } from "@/domain/sheet";
import { saySpan, type Span } from "@/domain/span";
import type { Member } from "../member";
import { refuseMember } from "./managers";

const METHODS = { card: "Card", bank: "Bank transfer", check: "Check", cash: "Cash", other: "Another way" };

/** The money that reached the workspace in a chosen time, newest first. A refund is money that left. */
export async function receivedReport(tx: Db, member: Member, span: Span) {
  refuseMember(member);
  const inSpan = and(
    eq(payments.workspaceId, member.workspaceId),
    gte(payments.receivedOn, span.from),
    lte(payments.receivedOn, span.to),
  );
  const rows = await tx
    .select({
      id: payments.id,
      date: payments.receivedOn,
      cents: payments.amountCents,
      method: payments.method,
      invoiceId: invoices.id,
      number: invoices.number,
      clientId: clients.id,
      clientName: clients.name,
      color: clients.color,
    })
    .from(payments)
    .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .where(and(inSpan, eq(invoices.currency, member.currency)))
    .orderBy(desc(payments.receivedOn), desc(payments.createdAt), desc(payments.id));
  const [other] = await tx
    .select({ id: payments.id })
    .from(payments)
    .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
    .where(and(inSpan, ne(invoices.currency, member.currency)))
    .limit(1);
  const total = rows.reduce((sum, row) => sum + row.cents, 0);
  const refunded = -rows.filter((row) => row.cents < 0).reduce((sum, row) => sum + row.cents, 0);
  const sheet: Sheet = {
    title: `Payments received ${saySpan(span)}`,
    about: [
      "What reached you, tax included, on the day it arrived. A refund is taken off.",
      ...(other ? [`Payments that weren't in ${member.currency} are left out.`] : []),
    ],
    days: [span.from, span.to],
    currency: member.currency,
    groups: [],
    columns: [
      { name: "Client", kind: "text" },
      { name: "Received", kind: "date" },
      { name: "Invoice", kind: "text" },
      { name: "How", kind: "text" },
      { name: "Amount", kind: "money" },
    ],
    sections: [
      {
        group: [],
        rows: rows.map((row) => ({
          key: row.id,
          color: row.color,
          href: `/money/${row.invoiceId}`,
          cells: [row.clientName, row.date, row.number, METHODS[row.method], row.cents],
        })),
      },
    ],
    total: ["Total", null, null, null, total],
  };
  const money = (cents: number) => formatMoney(cents, member.currency);
  const title = rows.length
    ? `${money(total)} received ${saySpan(span)}${refunded ? `, after ${money(refunded)} refunded` : ""}.`
    : `No payments received ${saySpan(span)}.`;
  return { title, sheet, received: rows };
}
