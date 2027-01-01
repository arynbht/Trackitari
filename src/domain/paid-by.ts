/** The ways money reaches the person, or goes back. Nothing is ever taken by the app itself. */
export const PAID_BY = ["bank", "cash", "check", "other"] as const;
export type PaidBy = (typeof PAID_BY)[number];

export const PAID_BY_NAMES: Record<PaidBy, string> = {
  bank: "Bank transfer",
  cash: "Cash",
  check: "Check",
  other: "Something else",
};

/** "Check, number 1042". A bank transfer is what an invoice asks for, so it isn't said. */
export const howItCame = ({ method, note }: { method: PaidBy; note: string }): string =>
  [method === "bank" ? "" : PAID_BY_NAMES[method], note].filter(Boolean).join(", ");
