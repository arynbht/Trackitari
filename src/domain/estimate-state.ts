/** Where an estimate stands. `replaced` has a newer version with a number, and was never answered. */
export type EstimateState = "draft" | "waiting" | "expired" | "replaced" | "accepted" | "declined";

type Facts = {
  issuedAt: Date | null;
  validUntil: string | null;
  answer: "accepted" | "declined" | null;
  replaced: boolean;
};

export function estimateState({ issuedAt, validUntil, answer, replaced }: Facts, today: string): EstimateState {
  if (!issuedAt) return "draft";
  if (answer) return answer;
  if (replaced) return "replaced";
  return validUntil && validUntil < today ? "expired" : "waiting";
}
