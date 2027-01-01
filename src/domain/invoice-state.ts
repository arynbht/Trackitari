export type InvoiceState = "draft" | "due" | "late" | "paid" | "canceled";

type Standing = { issuedAt: Date | null; voidedAt: Date | null; dueDate: string | null; balanceCents: number };

export function stateOf({ issuedAt, voidedAt, dueDate, balanceCents }: Standing, today: string): InvoiceState {
  if (voidedAt) return "canceled";
  if (!issuedAt) return "draft";
  if (balanceCents <= 0) return "paid";
  return dueDate !== null && dueDate < today ? "late" : "due";
}
