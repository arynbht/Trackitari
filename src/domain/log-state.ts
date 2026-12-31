/** Where a piece of time stands on its way to being paid for. */
export type LogState = "billed" | "unbillable" | "waiting" | "approved" | "unbilled";

export const STATE_NAMES: Record<LogState, string> = {
  billed: "On an invoice",
  unbillable: "Not billable",
  waiting: "Needs approval",
  approved: "Approved",
  unbilled: "Not billed",
};
