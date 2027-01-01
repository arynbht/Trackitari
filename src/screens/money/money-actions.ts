import { z } from "zod";
import { listClients } from "@/data/clients";
import { listCredits } from "@/data/credits";
import type { Tx } from "@/data/db";
import { billPrice, draftInvoice, pricesToBill } from "@/data/drafts";
import { listInvoices, type InvoiceRow } from "@/data/invoices";
import type { Me } from "@/data/me";
import { unbilledByClient } from "@/data/unbilled";
import { localDate } from "@/domain/time";
import { action } from "@/ui/app";
import type { Owed } from "./money-words";

/** What the Money page needs from the data file. */
export async function loadMoney(tx: Tx, me: Me, now: Date) {
  const today = localDate(now, me.timezone);
  const invoices = await listInvoices(tx, today);
  return {
    today,
    currency: me.currency,
    invoices,
    credits: await listCredits(tx),
    unpaid: invoices.filter(isUnpaid),
    hours: await unbilledByClient(tx),
    prices: await pricesToBill(tx),
    colors: new Map((await listClients(tx)).map((client) => [client.id, client.color])),
  };
}

export type Unpaid = InvoiceRow & { dueDate: string };

const isUnpaid = (invoice: InvoiceRow): invoice is Unpaid => invoice.state === "due" || invoice.state === "late";

/** What is still to pay, one sum for each currency. */
export function owedIn(unpaid: Unpaid[]): Owed[] {
  const sums = new Map<string, Owed>();
  for (const { currency, balanceCents, state } of unpaid) {
    const sum = sums.get(currency) ?? { currency, cents: 0, lateCents: 0 };
    sum.cents += balanceCents;
    if (state === "late") sum.lateCents += balanceCents;
    sums.set(currency, sum);
  }
  return [...sums.values()];
}

/** Brings the client's draft up to date with the hours to bill, making one if there is none. */
export const draftHours = action(z.string(), (tx, me, clientId) => draftInvoice(tx, me, clientId));

export const draftPrice = action(z.string(), (tx, me, projectId) => billPrice(tx, me, projectId));
