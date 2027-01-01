/** Where a piece of time stands on its way to being paid for. */
export type LogState = "unbillable" | "unbilled" | "billed";

export const STATE_NAMES: Record<LogState, string> = {
  unbillable: "Not billable",
  unbilled: "Not billed",
  billed: "On an invoice",
};
