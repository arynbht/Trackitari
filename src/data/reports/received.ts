import { between, eq, sql } from "drizzle-orm";
import { formatMoney } from "@/domain/money";
import { PAID_BY_NAMES } from "@/domain/paid-by";
import type { Period } from "@/domain/period";
import { sumOf, type Row, type Sheet } from "@/domain/sheet";
import { saySpan, spanOnPaper, type Span } from "@/domain/span";
import type { Tx } from "../db";
import type { Me } from "../me";
import { clients, givenBack, invoices, payments } from "../schema";
import { leftOut } from "./invoices-around";

const about = {
  invoiceId: invoices.id,
  printedNumber: sql<string>`${invoices.printedNumber}`,
  currency: invoices.currency,
  clientId: clients.id,
  clientName: clients.name,
  color: clients.color,
};

/** Payments, and money given back as less than nothing, the newest first. */
async function movedIn(tx: Tx, { from, to }: Period) {
  const came = await tx
    .select({
      id: payments.id,
      date: payments.receivedOn,
      cents: payments.amountCents,
      method: payments.method,
      note: payments.note,
      createdAt: payments.createdAt,
      ...about,
    })
    .from(payments)
    .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .where(between(payments.receivedOn, from, to));
  const went = await tx
    .select({
      id: givenBack.id,
      date: givenBack.givenOn,
      cents: sql<number>`-${givenBack.amountCents}`,
      method: givenBack.method,
      note: givenBack.note,
      createdAt: givenBack.createdAt,
      ...about,
    })
    .from(givenBack)
    .innerJoin(invoices, eq(invoices.id, givenBack.invoiceId))
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .where(between(givenBack.givenOn, from, to));
  return [...came, ...went].sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id),
  );
}

/** The money that arrived in a chosen time, and what was given back of it. */
export async function receivedReport(tx: Tx, me: Me, span: Span) {
  const all = await movedIn(tx, span);
  const received = all.filter((row) => row.currency === me.currency);
  const rows = received.map((row): Row => ({
    key: row.id,
    color: row.color,
    href: `/money/${row.invoiceId}`,
    cells: [row.clientName, row.date, row.printedNumber, howItMoved(row), row.cents],
  }));
  const sheet: Sheet = {
    title: `Payments, ${spanOnPaper(span)}`,
    about: [
      "What reached you, tax included, on the day it arrived. Money you gave back is below zero.",
      ...(all.length > received.length ? [leftOut(me.currency)] : []),
    ],
    file: `Payments ${span.from} to ${span.to}`,
    days: [span.from, span.to],
    currency: me.currency,
    groups: [],
    columns: [
      { name: "Client", kind: "text" },
      { name: "Day", kind: "date" },
      { name: "Invoice", kind: "text" },
      { name: "How", kind: "text" },
      { name: "Amount", kind: "money" },
    ],
    sections: [{ group: [], rows }],
    total: rows.length > 1 ? ["Total", null, null, null, sumOf(rows, 4)] : undefined,
  };
  return { title: headline(received, span, me.currency), sheet, received };
}

const howItMoved = ({ cents, method, note }: { cents: number; method: keyof typeof PAID_BY_NAMES; note: string }) =>
  [cents < 0 ? `Given back, ${PAID_BY_NAMES[method].toLowerCase()}` : PAID_BY_NAMES[method], note]
    .filter(Boolean)
    .join(", ");

function headline(moved: { cents: number }[], span: Span, currency: string): string {
  const came = moved.reduce((sum, { cents }) => sum + Math.max(0, cents), 0);
  const went = moved.reduce((sum, { cents }) => sum + Math.max(0, -cents), 0);
  const say = (cents: number) => formatMoney(cents, currency);
  if (!went) return came ? `${say(came)} arrived ${saySpan(span)}.` : `No money arrived ${saySpan(span)}.`;
  return came
    ? `${say(came)} arrived ${saySpan(span)}, and you gave ${say(went)} back.`
    : `You gave ${say(went)} back ${saySpan(span)}.`;
}
