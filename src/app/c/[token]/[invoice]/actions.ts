"use server";

import type { Route } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import { asService } from "@/db/client";
import { localDate } from "@/domain/time";
import { clientInvoice } from "@/server/client-page";
import { now } from "@/server/clock";
import { env } from "@/server/env";
import { recordStripeMoney } from "@/server/payments";
import { checkoutUrl } from "@/server/stripe";

/** Sends the client to Stripe to pay what is left. The link is checked again here. */
export async function payInvoice(token: string, id: string): Promise<void> {
  const page = `/c/${token}/${id}`;
  const found = z.uuid().safeParse(id).success ? await clientInvoice(token, id) : null;
  if (!found || !["sent", "overdue"].includes(found.invoice.status)) redirect(page as Route);
  const { owner, invoice } = found;
  if (!env.demo) redirect((await checkoutUrl(invoice, owner.workspaceId, `${env.appUrl}${page}`)) as Route);
  await asService((tx) =>
    recordStripeMoney(tx, {
      externalId: `sample_${crypto.randomUUID()}`,
      invoiceId: invoice.id,
      workspaceId: owner.workspaceId,
      amountCents: invoice.balanceCents,
      receivedOn: localDate(now(), "UTC"),
      note: "Paid by card",
    }),
  );
  redirect(`${page}?paid=1` as Route);
}
