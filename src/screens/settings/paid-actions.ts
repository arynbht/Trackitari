import { z } from "zod";
import { saveBank, saveNextInvoice } from "@/data/bank";
import { action } from "@/ui/app";

const upTo = (longest: number, what: string) => z.string().max(longest, `That ${what} is too long.`);

const paid = z.object({
  country: z.string(),
  accountName: upTo(160, "account name"),
  bankName: upTo(160, "bank name"),
  bankCode: upTo(40, "bank code"),
  accountNumber: upTo(60, "account number"),
  accountType: z.string(),
  extra: upTo(500, "note"),
  nextInvoice: z
    .string()
    .trim()
    .regex(/^[1-9]\d{0,8}$/, "Enter the next invoice number as a whole number, such as 1042.")
    .transform(Number),
});

export const savePaid = action(paid, async (tx, _me, { nextInvoice, ...bank }) => {
  await saveBank(tx, bank);
  await saveNextInvoice(tx, nextInvoice);
});
