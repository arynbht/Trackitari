// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"fetch":{"virtualServers":[{"url":"http://localhost:3000/src","directory":"./src"}]}}}
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openForTest } from "@test/open";
import { eq } from "drizzle-orm";
import { afterEach, expect, test, vi } from "vitest";
import { creditInvoice } from "@/data/credits";
import { meOf } from "@/data/me";
import { clients, credits, invoices, payments, reminders } from "@/data/schema";
import { saveSettings } from "@/data/settings";
import type { Native } from "@/native/native";
import { SAMPLE_NOW } from "@/sample/fill";
import { CreditScreen } from "./credit-screen";
import { InvoiceScreen } from "./invoice-screen";

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

/** 1040 is to Marsh Bakery for $940 and late, and 1039 to Harbor Dental is paid. */
const idOf = (native: Native, number: number) =>
  native.store.read(async (tx) => {
    const [row] = await tx.select({ id: invoices.id }).from(invoices).where(eq(invoices.number, number));
    return row!.id;
  });

async function invoice(number: number, own: Partial<Native> = {}) {
  const native = await openForTest(own);
  const id = await idOf(native, number);
  render(<InvoiceScreen id={id} />);
  await screen.findByRole("heading", { level: 1 });
  return { native, id, user: userEvent.setup() };
}

async function credit(netCents: number | null = 4_000) {
  const native = await openForTest();
  const invoiceId = await idOf(native, 1040);
  const id = await native.store.write(async (tx) => {
    await saveSettings(tx, { invoicePrefix: "INV-", invoiceDigits: 5 });
    return creditInvoice(tx, await meOf(tx), invoiceId, { netCents, reason: "One cake fewer" }, SAMPLE_NOW);
  });
  render(<CreditScreen id={id} />);
  await screen.findByRole("heading", { level: 1 });
  return { native, id, invoiceId, user: userEvent.setup() };
}

const headline = () => screen.getByRole("heading", { level: 1 }).textContent;
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const page = () => document.body.textContent ?? "";
const sees = (words: string) => waitFor(() => expect(page()).toContain(words), { timeout: 4_000 });

test("a part of an invoice can be credited, and says what is then owed before it is made", async () => {
  const { native, id, user } = await invoice(1040);
  await user.click(button("Credit this invoice"));
  const form = within(screen.getByRole("dialog"));
  expect(page()).toContain("Marsh Bakery then owes nothing on this invoice.");
  expect(page()).toContain(
    "Its hours and expenses stay billed: to bill them again, cancel the invoice instead, while nothing has been paid on it.",
  );
  await user.selectOptions(form.getByLabelText("How much"), "Part of it");
  await user.type(form.getByLabelText("Amount to take off"), "40");
  expect(page()).toContain("Marsh Bakery then owes $900 on this invoice.");
  await user.click(form.getByRole("button", { name: "Make the credit" }));
  expect((await form.findByRole("alert")).textContent).toBe("Say what the credit is for.");
  await user.type(form.getByLabelText("What it is for"), "One cake fewer");
  await user.click(form.getByRole("button", { name: "Make the credit" }));
  await waitFor(() => expect(window.location.hash).toMatch(/^#\/money\/credits\/.+/));
  const [made] = await native.store.read((tx) => tx.select().from(credits));
  expect(made).toMatchObject({ invoiceId: id, number: 1042, netCents: 4_000, reason: "One cake fewer" });
});

test("more than is left is refused in words", async () => {
  const { native, user } = await invoice(1040);
  await user.click(button("Credit this invoice"));
  await user.selectOptions(screen.getByLabelText("How much"), "Part of it");
  await user.type(screen.getByLabelText("Amount to take off"), "940.01");
  await user.type(screen.getByLabelText("What it is for"), "x");
  await user.click(button("Make the credit"));
  expect((await screen.findByRole("alert")).textContent).toBe("Only $940 is left to credit.");
  expect(await native.store.read((tx) => tx.$count(credits))).toBe(0);
});

test("a credit has its own page, PDF and email, in the printed number", async () => {
  const { native, user } = await credit();
  expect(headline()).toBe("$40 for Marsh Bakery,taken off invoice 1040.");
  const paper = within(screen.getByRole("article", { name: "Credit INV-01042" }));
  expect(paper.getByText("One cake fewer")).toBeTruthy();
  expect(paper.getByText("Total credit")).toBeTruthy();
  expect(paper.queryByText("How to pay")).toBeNull();
  await user.click(button("Save the PDF"));
  await sees("Saved to /Downloads/Credit INV-01042 Marsh Bakery.pdf");
  await user.click(button("Write the email"));
  await sees("You last wrote it on Dec 9, 2026.");
  const link = decodeURIComponent(vi.mocked(native.openLink).mock.calls[0]![0]);
  expect(link).toContain("mailto:hello@marshbakery.example");
  expect(link).toContain("It takes $40 off invoice 1040.");
});

test("a credit can be canceled, and then only says so", async () => {
  const { user } = await credit();
  await user.click(button("Cancel this credit"));
  expect(page()).toContain("$40 goes back on invoice 1040, and number INV-01042 stays used.");
  await user.click(button("Cancel the credit"));
  await waitFor(() => expect(headline()).toBe("Credit INV-01042 was canceled,so it takes nothing off."));
  expect(screen.queryByRole("button", { name: "Save the PDF" })).toBeNull();
  expect(screen.getByRole("link", { name: "See invoice 1040" })).toBeTruthy();
});

test("a credit that isn't there says so", async () => {
  await openForTest();
  render(<CreditScreen id="gone" />);
  expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("That credit isn't here.");
});

test("an invoice credited in full asks for nothing, and can't be canceled while the credit stands", async () => {
  const { invoiceId } = await credit(null);
  cleanup();
  render(<InvoiceScreen id={invoiceId} />);
  await waitFor(() => expect(headline()).toBe("$940 to Marsh Bakery,credited in full."));
  expect(page()).toContain("All of it is credited, so nothing is owed.");
  for (const name of ["Mark it paid", "Cancel this invoice", "Credit this invoice", /reminder/]) {
    expect(screen.queryByRole("button", { name })).toBeNull();
  }
  expect(screen.getByRole("link", { name: "Credit INV-01042, $940" })).toBeTruthy();
});

test("a credit on a paid invoice asks for money to be given back, which is written down by hand", async () => {
  const { native, id, user } = await invoice(1039);
  await native.store.write(async (tx) =>
    creditInvoice(tx, await meOf(tx), id, { netCents: 10_000, reason: "Less" }, SAMPLE_NOW),
  );
  cleanup();
  render(<InvoiceScreen id={id} />);
  await waitFor(() => expect(headline()).toBe("$2,220 to Harbor Dental,with $100 to give back."));
  expect(page()).toContain("Harbor Dental has paid $100 more than they owe. Send it back from your own bank");
  await user.click(button("Write down money given back"));
  const form = within(screen.getByRole("dialog"));
  expect(form.getByLabelText<HTMLInputElement>("Amount").value).toBe("100");
  await user.click(form.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(headline()).toContain("paid"));
  expect(page()).toContain("Given back Dec 9, 2026");
  await user.click(button("Take it off: $100 given back on Dec 9, 2026"));
  await waitFor(() => expect(headline()).toContain("with $100 to give back."));
});

test("how a payment came is kept, and shown with its note", async () => {
  const { native, user } = await invoice(1040);
  await user.click(button("Mark it paid"));
  const form = within(screen.getByRole("dialog"));
  await user.selectOptions(form.getByLabelText("How it came"), "Check");
  await user.type(form.getByLabelText("Note, if you want one"), "number 77");
  await user.click(form.getByRole("button", { name: "Save payment" }));
  await sees("Check, number 77");
  const kept = await native.store.read((tx) => tx.select().from(payments).where(eq(payments.method, "check")));
  expect(kept).toMatchObject([{ amountCents: 94_000, note: "number 77" }]);
});

test("a late invoice offers a reminder, and remembers the day it was written", async () => {
  const { native, user } = await invoice(1040);
  expect(page()).toContain("Marsh Bakery is 9 days late on $940.");
  await user.click(button("Write a reminder"));
  await sees("You wrote the first reminder on Dec 9, 2026.");
  expect(button("Write the second reminder")).toBeTruthy();
  const link = decodeURIComponent(vi.mocked(native.openLink).mock.calls[0]![0]);
  expect(link).toContain("A reminder about invoice 1040");
  expect(await native.store.read((tx) => tx.select({ kind: reminders.kind }).from(reminders))).toEqual([
    { kind: "first" },
  ]);
});

test("a reminder that doesn't open isn't remembered", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const { native, user } = await invoice(1040, { openLink: () => Promise.reject(new Error("No mail app")) });
  await native.store.write((tx) => tx.update(clients).set({ email: "" }));
  await user.click(button("Write a reminder"));
  expect((await screen.findByRole("alert")).textContent).toMatch(/^Your email didn't open. Write to .+ yourself\.$/);
  expect(await native.store.read((tx) => tx.$count(reminders))).toBe(0);
});
