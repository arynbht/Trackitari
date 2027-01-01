import { desc, max } from "drizzle-orm";
import { bankFields, type Bank, type BankNumber } from "@/domain/bank";
import type { Tx } from "./db";
import { Refusal } from "./refusal";
import { bank, business, invoices, numbersUsed } from "./schema";

export async function loadBank(tx: Tx): Promise<Bank> {
  const [row] = await tx
    .select({
      country: bank.country,
      accountName: bank.accountName,
      bankName: bank.bankName,
      bankCode: bank.bankCode,
      accountNumber: bank.accountNumber,
      accountType: bank.accountType,
      extra: bank.extra,
    })
    .from(bank);
  if (!row) throw new Error("The data file has no bank row");
  return row;
}

export async function saveBank(tx: Tx, input: Bank): Promise<void> {
  const { bankCode, accountNumber, accountTypes } = bankFields(input.country);
  await tx
    .update(bank)
    .set({
      country: input.country,
      accountName: input.accountName.trim(),
      bankName: input.bankName.trim(),
      bankCode: keptNumber(bankCode, input.bankCode),
      accountNumber: keptNumber(accountNumber, input.accountNumber),
      accountType: accountTypes.includes(input.accountType) ? input.accountType : "",
      extra: input.extra.trim(),
    })
    .catch(withoutWhatWasTyped);
}

function keptNumber(field: BankNumber, typed: string): string {
  const kept = field.keep(typed);
  if (kept && !field.check(typed)) throw new Refusal(field.shouldBe);
  return kept;
}

/** Drizzle's error quotes what it was writing, account number and all, so only SQLite's own is passed on. */
function withoutWhatWasTyped(error: unknown): never {
  throw new Error("The bank details weren't written", { cause: error instanceof Error ? error.cause : undefined });
}

export async function saveNextInvoice(tx: Tx, next: number): Promise<void> {
  const [row] = await tx.select({ used: max(numbersUsed.number) }).from(numbersUsed);
  const used = row?.used ?? 0;
  if (next <= used) throw new Refusal(`Invoice ${used} is used already, so enter ${used + 1} or higher.`);
  await tx.update(business).set({ nextInvoice: next });
}

export async function newestInvoice(tx: Tx): Promise<string | null> {
  const [row] = await tx
    .select({ id: invoices.id })
    .from(invoices)
    .orderBy(desc(invoices.createdAt), desc(invoices.number))
    .limit(1);
  return row?.id ?? null;
}
