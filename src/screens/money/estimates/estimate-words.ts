import type { EstimateLine, EstimateSheet } from "@/data/estimate-sheet";
import type { EstimateRow } from "@/data/estimates";
import type { EstimateState } from "@/domain/estimate-state";
import { formatMoney, formatRange, type Ends } from "@/domain/money";
import { formatDate, formatMinutes } from "@/domain/time";

/** What an estimate comes to: what was agreed once there is a yes, and before that what was asked. */
export const worthOf = ({
  totalCents,
  totalToCents,
  agreed,
}: Pick<EstimateSheet, "totalCents" | "totalToCents" | "agreed">): Ends =>
  agreed ? { from: agreed.totalCents, to: agreed.totalCents } : { from: totalCents, to: totalToCents };

const waitingIn = (estimates: EstimateRow[]) => estimates.filter((estimate) => estimate.state === "waiting");

/** What clients have been asked and haven't answered. */
export function headline(estimates: EstimateRow[]): string {
  if (!estimates.length) return "No estimates yet.";
  const waiting = waitingIn(estimates);
  const [first] = waiting;
  if (!first) return "No estimate is waiting for an answer.";
  if (waiting.some((estimate) => estimate.currency !== first.currency)) {
    return `${waiting.length} estimates are waiting for a yes.`;
  }
  const from = waiting.reduce((sum, estimate) => sum + estimate.totalCents, 0);
  const to = waiting.reduce((sum, estimate) => sum + estimate.totalToCents, 0);
  return `${formatRange({ from, to }, first.currency)} is waiting for a yes.`;
}

/** "10:00 to 14:00 at $100". Empty for a fixed amount. */
export function hoursOf({ minutes, toMinutes, rateCents }: EstimateLine, currency: string): string {
  if (minutes === null) return "";
  const hours =
    toMinutes === null ? formatMinutes(minutes) : `${formatMinutes(minutes)} to ${formatMinutes(toMinutes)}`;
  return `${hours} at ${formatMoney(rateCents ?? 0, currency)}`;
}

export const priceOf = ({ amountCents, toAmountCents }: EstimateLine, currency: string): string =>
  formatRange({ from: amountCents, to: toAmountCents ?? amountCents }, currency);

export function standing({ state, issueDate, validUntil, started }: EstimateRow): string {
  switch (state) {
    case "draft":
      return "Not sent yet";
    case "waiting":
      return `Waiting since ${formatDate(issueDate!)}`;
    case "expired":
      return `Ran out ${formatDate(validUntil!)}`;
    case "replaced":
      return "Has a newer version";
    case "accepted":
      return started ? "Accepted, project started" : "Accepted";
    case "declined":
      return "Turned down";
  }
}

type Said = { state: EstimateState; total: string; client: string | undefined; validUntil: string | null };

/** One estimate's headline. */
export function sentence({ state, total, client, validUntil }: Said): string {
  switch (state) {
    case "draft":
      return client ? `${total} for ${client}, not sent yet.` : `A new estimate, ${total} so far.`;
    case "waiting":
      return `${total} is waiting for a yes from ${client}.`;
    case "expired":
      return `${total} for ${client} ran out ${formatDate(validUntil!)}.`;
    case "replaced":
      return `${total} for ${client} has a newer version.`;
    case "accepted":
      return `${client} said yes to ${total}.`;
    case "declined":
      return `${client} said no to ${total}.`;
  }
}
