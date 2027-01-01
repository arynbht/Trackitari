import { and, asc, eq, sql } from "drizzle-orm";
import type { Tx } from "./db";
import { agreedToBill } from "./schema";

/** A line for every fixed amount agreed beside the hours of a project that is on no invoice and no draft. */
export const agreedLines = (tx: Tx, clientId: string) =>
  tx
    .select({
      estimateLineId: agreedToBill.lineId,
      heading: agreedToBill.projectName,
      description: agreedToBill.description,
      amountCents: agreedToBill.amountCents,
    })
    .from(agreedToBill)
    .where(
      and(
        eq(agreedToBill.clientId, clientId),
        sql`not exists (select 1 from invoice_lines l join invoices i on i.id = l.invoice_id
          where l.estimate_line_id = ${agreedToBill.lineId} and i.issued_at is null)`,
      ),
    )
    .orderBy(asc(agreedToBill.projectName), asc(agreedToBill.answeredAt), asc(agreedToBill.position));
