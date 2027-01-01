import { between, desc, eq } from "drizzle-orm";
import { formatMoney } from "@/domain/money";
import type { Sheet } from "@/domain/sheet";
import { saySpan, spanOnPaper, type Span } from "@/domain/span";
import type { Tx } from "../db";
import type { Me } from "../me";
import { clients, invoices, payments } from "../schema";
import { leftOut } from "./earnings";

/** The money that arrived in a chosen time, the newest first. */
export async function receivedReport(tx: Tx, me: Me, span: Span) {
  const all = await tx
    .select({
      id: payments.id,
      date: payments.receivedOn,
      cents: payments.amountCents,
      invoiceId: invoices.id,
      number: invoices.number,
      currency: invoices.currency,
      clientId: clients.id,
      clientName: clients.name,
      color: clients.color,
    })
    .from(payments)
    .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .where(between(payments.receivedOn, span.from, span.to))
    .orderBy(desc(payments.receivedOn), desc(payments.createdAt), desc(payments.id));
  const received = all.filter((row) => row.currency === me.currency);
  const total = received.reduce((sum, row) => sum + row.cents, 0);
  const sheet: Sheet = {
    title: `Payments, ${spanOnPaper(span)}`,
    about: [
      "What reached your bank, tax included, on the day it arrived.",
      ...(all.length > received.length ? [leftOut(me.currency)] : []),
    ],
    file: `Payments ${span.from} to ${span.to}`,
    days: [span.from, span.to],
    currency: me.currency,
    groups: [],
    columns: [
      { name: "Client", kind: "text" },
      { name: "Arrived", kind: "date" },
      { name: "Invoice", kind: "text" },
      { name: "Amount", kind: "money" },
    ],
    sections: [
      {
        group: [],
        rows: received.map((row) => ({
          key: row.id,
          color: row.color,
          href: `/money/${row.invoiceId}`,
          cells: [row.clientName, row.date, String(row.number), row.cents],
        })),
      },
    ],
    total: received.length > 1 ? ["Total", null, null, total] : undefined,
  };
  const title = received.length
    ? `${formatMoney(total, me.currency)} arrived ${saySpan(span)}.`
    : `No money arrived ${saySpan(span)}.`;
  return { title, sheet, received };
}
