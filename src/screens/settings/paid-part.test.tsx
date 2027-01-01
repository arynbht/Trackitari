// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test } from "vitest";
import { openForTest } from "@test/open";
import { loadBank } from "@/data/bank";
import { bank, invoices } from "@/data/schema";
import { loadSettings } from "@/data/settings";
import { SettingsScreen } from "./settings-screen";

afterEach(cleanup);

async function paidPart() {
  render(<SettingsScreen />);
  const part = within(await screen.findByRole("region", { name: "How you get paid" }));
  await part.findByRole("button", { name: "Save" });
  return part;
}

const input = (part: Awaited<ReturnType<typeof paidPart>>, label: string) =>
  part.getByLabelText<HTMLInputElement>(label);

async function retype(field: HTMLInputElement, text: string) {
  await userEvent.clear(field);
  await userEvent.type(field, text);
}

test("shows what is saved, and links to the newest invoice", async () => {
  const { store } = await openForTest();
  const part = await paidPart();
  expect(input(part, "Your bank is in").value).toBe("US");
  expect(input(part, "Routing number").value).toBe("000000000");
  expect(input(part, "Account type").value).toBe("Business checking");
  expect(input(part, "Next invoice number").value).toBe("1042");
  const rows = await store.read((tx) => tx.select().from(invoices));
  const newest = rows.find((row) => row.number === 1041);
  const link = part.getByRole("link", { name: "See it on an invoice" });
  expect(link.getAttribute("href")).toBe(`#/money/${newest?.id}`);
});

test("changing the country changes the fields, and it saves", async () => {
  const { store } = await openForTest();
  const part = await paidPart();
  await userEvent.selectOptions(input(part, "Your bank is in"), "United Kingdom");
  expect(part.queryByLabelText("Routing number")).toBeNull();
  expect(part.queryByLabelText("Account type")).toBeNull();
  await retype(input(part, "Sort code"), "12-34-56");
  await retype(input(part, "Account number"), "1234 5678");
  await retype(input(part, "Next invoice number"), "2000");
  await userEvent.click(part.getByRole("button", { name: "Save" }));
  expect(await part.findByText("Saved")).toBeTruthy();
  expect(await store.read(loadBank)).toMatchObject({ country: "GB", bankCode: "123456", accountNumber: "12345678" });
  expect((await store.read(loadSettings)).nextInvoice).toBe(2000);
});

test("a used invoice number is refused, and nothing is saved", async () => {
  const { store } = await openForTest();
  const part = await paidPart();
  await retype(input(part, "Bank"), "Another Bank");
  await retype(input(part, "Next invoice number"), "1041");
  await userEvent.click(part.getByRole("button", { name: "Save" }));
  expect((await part.findByRole("alert")).textContent).toBe("Invoice 1041 is used already, so enter 1042 or higher.");
  expect((await store.read(loadBank)).bankName).toBe("First Example Bank");
});

test("with no country saved it starts from the computer's language, and no invoice means no link", async () => {
  const { store } = await openForTest({ empty: true });
  expect(await store.read((tx) => tx.select().from(invoices))).toEqual([]);
  await store.write((tx) => tx.update(bank).set({ country: "" }));
  const part = await paidPart();
  expect(input(part, "Your bank is in").value).toBe("US");
  expect(part.queryByRole("link", { name: "See it on an invoice" })).toBeNull();
});
