import { plainAmount, writeCsv } from "@/domain/csv";
import { typedDistanceRate, UNIT_NAMES } from "@/domain/drive";
import { CATEGORIES } from "@/domain/expense";
import type { ExpenseRow } from "./expenses";

type Column = [title: string, value: (row: ExpenseRow) => string];

/** Expenses for a spreadsheet or whoever does the taxes. */
export function expenseCsv(rows: ExpenseRow[], currency: string): string {
  const columns: Column[] = [
    ["Date", ({ day }) => day],
    ["What for", ({ description }) => description],
    ["Category", ({ category }) => CATEGORIES[category]],
    ["Client", ({ client }) => client?.name ?? ""],
    ["Project", ({ project }) => project?.name ?? ""],
    ["Distance", ({ drive }) => (drive ? String(drive.tenths / 10) : "")],
    ["Unit", ({ drive }) => (drive ? UNIT_NAMES[drive.unit].many : "")],
    [`Rate (${currency})`, ({ drive }) => typedDistanceRate(drive?.rate ?? null)],
    [`Amount (${currency})`, ({ amountCents }) => plainAmount(amountCents)],
    [`Client pays (${currency})`, ({ billable, chargeCents }) => (billable ? plainAmount(chargeCents) : "")],
    ["Invoice", ({ invoice }) => (invoice ? (invoice.printedNumber ?? "Draft") : "")],
    ["Receipt", ({ receipt }) => receipt?.name ?? ""],
  ];
  return writeCsv([columns.map(([title]) => title), ...rows.map((row) => columns.map(([, value]) => value(row)))]);
}
