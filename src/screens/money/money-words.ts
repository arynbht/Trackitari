import type { InvoiceRow } from "@/data/invoices";
import type { Unbilled } from "@/data/unbilled";
import { formatMoney } from "@/domain/money";
import { daysBetween, formatDate, formatMinutes } from "@/domain/time";

export type Owed = { currency: string; cents: number; lateCents: number };

export function headline(owed: Owed[]): { title: string; attention: string | null } {
  if (!owed.length) return { title: "Nobody owes you anything right now.", attention: null };
  const late = owed.filter((sum) => sum.lateCents > 0);
  const total = owed.map((sum) => formatMoney(sum.cents, sum.currency)).join(" and ");
  if (!late.length) return { title: `You are owed ${total}.`, attention: null };
  const allLate = owed.every((sum) => sum.lateCents === sum.cents);
  const lateTotal = late.map((sum) => formatMoney(sum.lateCents, sum.currency)).join(" and ");
  return { title: `You are owed ${total},`, attention: `and ${allLate ? "all" : lateTotal} of it is late.` };
}

export function lateBy(dueDate: string, today: string): string {
  const days = daysBetween(dueDate, today);
  return `${days} ${days === 1 ? "day" : "days"} late`;
}

export const dueOn = (dueDate: string, today: string): string =>
  dueDate === today ? "Due today" : `Due ${formatDate(dueDate)}`;

type Standing = Pick<InvoiceRow, "state" | "dueDate" | "paidOn" | "balanceCents" | "currency">;

/** Where an invoice stands, in a few words. */
export function standing({ state, dueDate, paidOn, balanceCents, currency }: Standing, today: string): string {
  if (state === "draft") return "Not sent yet";
  if (state === "canceled") return "Canceled";
  if (balanceCents < 0) return `${formatMoney(-balanceCents, currency)} to give back`;
  if (state === "credited") return "Credited";
  if (state === "paid") return paidOn ? `Paid ${formatDate(paidOn)}` : "Paid";
  return state === "late" ? lateBy(dueDate ?? today, today) : dueOn(dueDate ?? today, today);
}

export const invoiceName = (printed: string | null): string => printed ?? "Draft";

export const draftLabel = (hasDraft: boolean): string => (hasDraft ? "Open the draft" : "Draft invoice");

const LIST = new Intl.ListFormat("en-US");

type ToBill = Pick<Unbilled, "minutes" | "agreed" | "expenses" | "repeats">;

/** "3:15 hours, 2 expenses, and 1 repeating bill, " */
export function workToBill({ minutes, agreed, expenses, repeats }: ToBill): string {
  const parts = [
    minutes ? `${formatMinutes(minutes)} hours` : "",
    agreed ? `${agreed} fixed ${agreed === 1 ? "amount" : "amounts"}` : "",
    expenses ? `${expenses} ${expenses === 1 ? "expense" : "expenses"}` : "",
    repeats ? `${repeats} repeating ${repeats === 1 ? "bill" : "bills"}` : "",
  ];
  return `${LIST.format(parts.filter(Boolean))}, `;
}

export const priceToBill = (projectName: string): string => `Fixed price for ${projectName}, `;

export const NOTHING_TO_BILL = "Finished time you charge for is added up here.";

export const noInvoices = (canDraft: boolean): string =>
  canDraft
    ? "Your first invoice starts with Draft invoice, under Ready to bill."
    : "Your first invoice starts with the time you log.";

export const LOG_TIME = "Log time";
