import { mailto } from "./invoice-email";
import { formatMoney } from "./money";
import { addDays, daysBetween, formatDate, weekStart } from "./time";

/** `soon` is a friendly note before the due day. The others follow once it is late. */
export const REMINDERS = ["soon", "first", "second", "last"] as const;
export type ReminderKind = (typeof REMINDERS)[number];
export type Written = { kind: ReminderKind; on: string };

/** An invoice is about to be due this many days before. */
const SOON_DAYS = 3;
/** How long a client gets to answer before the next reminder is suggested. */
const WAIT_DAYS = 7;

export type NextReminder = {
  kind: ReminderKind;
  /** Whether it is time for it. The person can always write it sooner. */
  ready: boolean;
};

/** The reminder that comes next for an unpaid invoice, or null when it isn't nearly due. */
export function nextReminder(dueDate: string, written: Written[], today: string): NextReminder | null {
  const late = daysBetween(dueDate, today);
  if (late < -SOON_DAYS) return null;
  if (late <= 0) return { kind: "soon", ready: !written.some(({ kind }) => kind === "soon") };
  const sent = written.filter(({ kind }) => kind !== "soon");
  const kind = (["first", "second"] as const)[sent.length] ?? "last";
  return { kind, ready: sent.every(({ on }) => daysBetween(on, today) >= WAIT_DAYS) };
}

export type RemindedInvoice = {
  printedNumber: string;
  fromName: string;
  totalCents: number;
  balanceCents: number;
  currency: string;
  dueDate: string;
  written: Written[];
};

/** A new email that asks for the money kindly. It never carries the bank details: those are on the PDF. */
export function reminderEmail(invoice: RemindedInvoice, kind: ReminderKind, email: string, today: string): string {
  const { subject, lines } = WORDS[kind](invoice, today);
  return mailto(email, subject, ["Hello,", "", ...lines, "", "Thank you,", invoice.fromName]);
}

type Words = (invoice: RemindedInvoice, today: string) => { subject: string; lines: string[] };

const WORDS: Record<ReminderKind, Words> = {
  soon: (invoice) => ({
    subject: `Invoice ${invoice.printedNumber} is due on ${day(invoice.dueDate)}`,
    lines: [
      `This is a friendly note that invoice ${invoice.printedNumber} is due on ${day(invoice.dueDate)}. ${owed(invoice)}`,
      "",
      `${reference(invoice)} If you have paid it already, please ignore this.`,
    ],
  }),
  first: (invoice) => ({
    subject: `A reminder about invoice ${invoice.printedNumber}`,
    lines: [
      `Invoice ${invoice.printedNumber} was due on ${day(invoice.dueDate)}, and I haven't seen the payment yet. ${owed(invoice)} It may simply have slipped by.`,
      "",
      `${reference(invoice)} If it is on its way already, please ignore this.`,
    ],
  }),
  second: (invoice) => ({
    subject: `A second reminder about invoice ${invoice.printedNumber}`,
    lines: [
      `${wroteOn(invoice.written)} about invoice ${invoice.printedNumber}, which was due on ${day(invoice.dueDate)}. ${owed(invoice)}`,
      "",
      "Could you let me know when I can expect it? If something on the invoice isn't right, please tell me and I will look at it.",
      "",
      reference(invoice),
    ],
  }),
  last: (invoice, today) => ({
    subject: `A last reminder about invoice ${invoice.printedNumber}`,
    lines: [
      `This is my last reminder about invoice ${invoice.printedNumber}, which was due on ${day(invoice.dueDate)}, ${daysBetween(invoice.dueDate, today)} days ago. ${owed(invoice)}`,
      "",
      `Please pay it by ${day(addDays(today, WAIT_DAYS))}, or write to me before then, so we can agree on what to do.`,
      "",
      reference(invoice),
    ],
  }),
};

const day = (date: string) => formatDate(date, "full");

const reference = ({ printedNumber }: RemindedInvoice) =>
  `Please put the reference Invoice ${printedNumber} on your payment.`;

function owed({ totalCents, balanceCents, currency }: RemindedInvoice): string {
  const left = formatMoney(balanceCents, currency);
  return balanceCents < totalCents
    ? `${left} of ${formatMoney(totalCents, currency)} is still to pay.`
    : `It comes to ${left}.`;
}

function wroteOn(written: Written[]): string {
  const last = written.at(-1);
  return last ? `I wrote to you on ${day(last.on)}` : "I wrote to you";
}

/** The month whose hours should be billed by now: on its last day, and through the week after it. */
export function monthToBill(today: string): { lastDay: string; over: boolean } | null {
  if (addDays(today, 1).endsWith("-01")) return { lastDay: today, over: false };
  const dayOfMonth = Number(today.slice(8));
  return dayOfMonth <= 7 ? { lastDay: addDays(today, -dayOfMonth), over: true } : null;
}

/** The newest day before today that the person works on, such as Friday on a Monday. Null if they work on none. */
export function lastWorkDay(today: string, workDays: string): string | null {
  for (let back = 1; back <= 7; back++) {
    const date = addDays(today, -back);
    const dayOfWeek = daysBetween(weekStart(date), date) + 1;
    if (workDays.includes(String(dayOfWeek))) return date;
  }
  return null;
}
