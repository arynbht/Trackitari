import { z } from "zod";
import type { Tx } from "@/data/db";
import { expenseCsv } from "@/data/expense-csv";
import {
  deleteExpense,
  drivingTerms,
  expenseClients,
  firstExpenseYear,
  listExpenses,
  saveExpense,
  type ExpenseInput,
} from "@/data/expenses";
import { putReceipt, type ChosenFile } from "@/data/files";
import type { Me } from "@/data/me";
import { messageFrom, report, type Result } from "@/data/refusal";
import { saveSettings } from "@/data/settings";
import { openProjects } from "@/data/time";
import { parseDistance, parseDistanceRate } from "@/domain/drive";
import { CATEGORY_KEYS, parsePercent, spanFrom, type Span } from "@/domain/expense";
import { parseMoney } from "@/domain/money";
import { localDate } from "@/domain/time";
import { action, app, read } from "@/ui/app";
import { readChosen } from "../../files/file-actions";
import { fitReceipt } from "./fit-receipt";

/** What the Expenses page needs from the data file: a whole year, whichever part of it is shown. */
export async function loadExpenses(tx: Tx, me: Me, now: Date, when: string | null) {
  const today = localDate(now, me.timezone);
  const span = spanFrom(when, today);
  return {
    span,
    today,
    currency: me.currency,
    year: await listExpenses(tx, { from: `${span.year}-01-01`, to: `${span.year}-12-31` }),
    firstYear: await firstExpenseYear(tx),
    driving: await drivingTerms(tx),
    clients: await expenseClients(tx),
    projects: await openProjects(tx),
  };
}

/** Text that has to be read as more than nothing. */
const typed = (parse: (text: string) => number | null, message: string) =>
  z.string().transform((text, context) => {
    const value = parse(text);
    if (value) return value;
    context.addIssue({ code: "custom", message });
    return z.NEVER;
  });

/** Money that was spent, or a drive, with what each mile comes to when that isn't in Settings yet. */
const cost = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("spent"), amount: typed(parseMoney, "Enter what you spent, such as 45 or 12.50.") }),
  z.object({
    kind: z.literal("drive"),
    distance: typed(parseDistance, "Enter how far you drove, such as 12 or 12.4."),
    terms: z
      .object({
        unit: z.enum(["mi", "km"]),
        rate: typed(parseDistanceRate, "Enter what each one comes to, such as 0.70."),
      })
      .nullable(),
  }),
]);

const expense = z.object({
  id: z.uuid().nullable(),
  day: z.iso.date("Choose the day you spent it."),
  cost,
  description: z
    .string()
    .trim()
    .min(1, "Say what it was for.")
    .max(500, "That is too long. Keep it under 500 letters."),
  category: z.enum(CATEGORY_KEYS),
  /** A client, one of their projects, or nobody. */
  clientId: z.uuid().nullable(),
  projectId: z.uuid().nullable(),
  billable: z.boolean(),
  markup: z.string().transform((text, context) => {
    const points = parsePercent(text);
    if (points !== null) return points;
    context.addIssue({ code: "custom", message: "Enter what you add as a percentage from 0 to 100, such as 10." });
    return z.NEVER;
  }),
  receipt: z.custom<ChosenFile>().nullable(),
});

export type TypedExpense = Omit<z.input<typeof expense>, "receipt">;

const costOf = (paid: z.output<typeof cost>): ExpenseInput["cost"] =>
  paid.kind === "drive" ? { distanceTenths: paid.distance } : { amountCents: paid.amount };

const keep = action(expense, async (tx, me, { cost: paid, markup, receipt, ...input }, now) => {
  if (paid.kind === "drive" && paid.terms) {
    await saveSettings(tx, { distanceUnit: paid.terms.unit, distanceRate: paid.terms.rate });
  }
  const id = await saveExpense(tx, me, { ...input, markupBasisPoints: markup, cost: costOf(paid) }, now);
  if (receipt) await putReceipt(tx, id, receipt, now);
});

/** The expense and its receipt are one change, so neither is kept without the other. */
export async function keepExpense(input: TypedExpense, receipt: File | null): Promise<Result<void>> {
  if (!receipt) return keep({ ...input, receipt: null });
  const chosen = await readChosen(await fitReceipt(receipt));
  return chosen.ok ? keep({ ...input, receipt: chosen.data }) : chosen;
}

export const removeExpense = action(z.uuid(), (tx, _me, id) => deleteExpense(tx, id));

/** Saves what is shown as a file, and says where it went. */
export async function downloadExpenses(span: Span): Promise<Result<string>> {
  try {
    const text = await read(async (tx, me) => expenseCsv(await listExpenses(tx, span), me.currency));
    const name = `expenses-${span.month ?? span.year}.csv`;
    return { ok: true, data: await app().saveFile(name, new TextEncoder().encode(text)) };
  } catch (error) {
    report(error);
    return { ok: false, error: messageFrom(error) ?? "The file didn't save. Try again." };
  }
}
