/** `credited` is when credits took all of it off, so nobody owes it, whether or not it was paid. */
export type InvoiceState = "draft" | "due" | "late" | "paid" | "credited" | "canceled";

/** Whether a paper in this state still asks for money, so it says how to pay. */
export const asksForMoney = (state: InvoiceState): boolean => ["draft", "due", "late"].includes(state);

type Standing = {
  issuedAt: Date | null;
  voidedAt: Date | null;
  dueDate: string | null;
  totalCents: number;
  creditedCents: number;
  balanceCents: number;
};

export function stateOf(
  { issuedAt, voidedAt, dueDate, totalCents, creditedCents, balanceCents }: Standing,
  today: string,
): InvoiceState {
  if (voidedAt) return "canceled";
  if (!issuedAt) return "draft";
  if (creditedCents >= totalCents) return "credited";
  if (balanceCents <= 0) return "paid";
  return dueDate !== null && dueDate < today ? "late" : "due";
}
