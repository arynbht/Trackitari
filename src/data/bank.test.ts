import { sql } from "drizzle-orm";
import { expect, test } from "vitest";
import { atWork, toldWhy } from "@test/at-work";
import type { Bank } from "@/domain/bank";
import { loadBank, newestInvoice, saveBank, saveNextInvoice } from "./bank";
import { invoiceLines, invoices } from "./schema";
import { loadSettings } from "./settings";

const GB: Bank = {
  country: "GB",
  accountName: " Pike Software ",
  bankName: "First Example Bank",
  bankCode: "12-34-56",
  accountNumber: "1234 5678",
  accountType: "Savings",
  extra: "",
};

test("the bank details are kept, without the spaces and dashes in the numbers", async () => {
  const { run } = await atWork();
  await run((tx) => saveBank(tx, GB));
  expect(await run(loadBank)).toEqual({
    ...GB,
    accountName: "Pike Software",
    bankCode: "123456",
    accountNumber: "12345678",
    accountType: "",
  });
});

test("everything can be left empty", async () => {
  const { run } = await atWork();
  await run((tx) => saveBank(tx, { ...GB, bankCode: "", accountNumber: "" }));
  expect(await run(loadBank)).toMatchObject({ bankCode: "", accountNumber: "" });
});

test.each([
  [{ bankCode: "12345" }, "A sort code is 6 digits, such as 12-34-56."],
  [{ accountNumber: "1234567" }, "A UK account number is 8 digits."],
  [
    { country: "DE", bankCode: "", accountNumber: "DE00 1234" },
    "Check the IBAN: it starts with two letters and two check digits, and these don't add up.",
  ],
])("a number that can't be right is refused and nothing is saved: %o", async (typed, why) => {
  const { run } = await atWork();
  expect(await toldWhy(run((tx) => saveBank(tx, { ...GB, ...typed })))).toBe(why);
  expect(await run(loadBank)).toMatchObject({ accountNumber: "" });
});

test("a write that fails never carries the account number", async () => {
  const { run } = await atWork();
  await run((tx) => tx.run(sql`create trigger broken before update on bank begin select raise(abort, 'broken'); end`));
  const error: unknown = await run((tx) => saveBank(tx, GB)).catch((thrown: unknown) => thrown);
  expect(error).toBeInstanceOf(Error);
  const { message, stack, cause } = error as Error;
  expect(`${message} ${stack} ${String(cause)}`).not.toContain("12345678");
});

async function issue(run: Awaited<ReturnType<typeof atWork>>["run"], clientId: string, number: number) {
  await run(async (tx) => {
    const draft = { id: `invoice-${number}`, clientId, currency: "USD", termsDays: 30 };
    await tx.insert(invoices).values({ ...draft, createdAt: new Date(number) });
    await tx.insert(invoiceLines).values({ invoiceId: draft.id, position: 0, amountCents: 100 });
    await tx.run(
      sql`update invoices set number = ${number}, issue_date = '2026-12-01', due_date = '2026-12-31', issued_at = 1 where id = ${draft.id}`,
    );
  });
}

test("the next invoice number must be above every number already used", async () => {
  const { run, clientId } = await atWork();
  await issue(run, clientId, 2000);
  expect(await toldWhy(run((tx) => saveNextInvoice(tx, 2000)))).toBe(
    "Invoice 2000 is used already, so enter 2001 or higher.",
  );
  await run((tx) => saveNextInvoice(tx, 2001));
  expect((await run(loadSettings)).nextInvoice).toBe(2001);
});

test("the newest invoice is found, and there may be none", async () => {
  const { run, clientId } = await atWork();
  expect(await run(newestInvoice)).toBeNull();
  await issue(run, clientId, 7);
  await issue(run, clientId, 8);
  expect(await run(newestInvoice)).toBe("invoice-8");
});
