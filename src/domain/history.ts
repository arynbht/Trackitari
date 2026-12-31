import { z } from "zod";

/** One write to an invoice or one of its payments. `before` and `after` are the whole row. */
export type HistoryRow = {
  table: string;
  action: string;
  before: unknown;
  after: unknown;
  /** The day in the workspace's time zone. */
  date: string;
  /** Null when nobody was signed in. */
  actorId: string | null;
  by: string;
};

type What =
  | { kind: "draft_made" }
  | { kind: "draft_changed" }
  | { kind: "sent"; number: string }
  | { kind: "received"; amountCents: number }
  | { kind: "taken_back"; amountCents: number }
  | { kind: "voided"; reason: string };

export type HistoryEvent = What & { date: string; by: string };

const invoice = z.object({
  number: z.string().nullable(),
  sent_at: z.string().nullable(),
  voided_at: z.string().nullable(),
  void_reason: z.string(),
});
const payment = z.object({ amount_cents: z.number().int() });

function paymentEvent({ action, after }: HistoryRow): What | null {
  if (action !== "insert") return null;
  const { amount_cents } = payment.parse(after);
  return amount_cents > 0
    ? { kind: "received", amountCents: amount_cents }
    : { kind: "taken_back", amountCents: -amount_cents };
}

function invoiceEvent({ action, before, after }: HistoryRow): What | null {
  if (action === "insert") return { kind: "draft_made" };
  if (action !== "update") return null;
  const was = invoice.parse(before);
  const is = invoice.parse(after);
  if (!was.voided_at && is.voided_at) return { kind: "voided", reason: is.void_reason };
  if (!was.sent_at && is.sent_at) return { kind: "sent", number: is.number ?? "" };
  // Saving a draft without changing it still writes a row.
  const edited = !is.sent_at && JSON.stringify(before) !== JSON.stringify(after);
  return edited ? { kind: "draft_changed" } : null;
}

/** The few things a person cares about, in the order of the rows. */
export function eventsFrom(rows: HistoryRow[]): HistoryEvent[] {
  const changedOn = new Set<string>();
  return rows.flatMap((row) => {
    const what = row.table === "payments" ? paymentEvent(row) : invoiceEvent(row);
    if (!what) return [];
    if (what.kind === "draft_changed") {
      const personsDay = `${row.date} ${row.actorId}`;
      if (changedOn.has(personsDay)) return [];
      changedOn.add(personsDay);
    }
    return [{ ...what, date: row.date, by: row.by }];
  });
}
