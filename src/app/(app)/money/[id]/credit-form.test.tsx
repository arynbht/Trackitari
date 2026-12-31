// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import type { InvoiceDocument } from "@/server/document";
import { credit } from "../actions";
import { CreditInvoice } from "./credit-form";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), unstable_rethrow: () => {} }));
vi.mock("../actions", () => ({ credit: vi.fn(async () => ({ ok: true, data: "cr1" })) }));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/** $1,000 with 10% tax, on which nothing is paid. */
const invoice = {
  id: "i1",
  number: "INV-0040",
  to: { name: "Harbor Dental" },
  currency: "USD",
  totalCents: 110_000,
  creditedCents: 0,
  balanceCents: 110_000,
  taxBasisPoints: 1000,
} as InvoiceDocument;

const show = (change: Partial<InvoiceDocument> = {}) => {
  render(<CreditInvoice invoice={{ ...invoice, ...change }} />);
  fireEvent.click(screen.getByRole("button", { name: "Credit this invoice" }));
};
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const make = () => fireEvent.click(screen.getByRole("button", { name: "Make the credit" }));
const words = () => screen.getByRole("dialog").textContent;

test("all of it leaves nothing owed", async () => {
  show();
  expect(words()).toContain("All of it, $1,100");
  expect(words()).toContain("Harbor Dental then owes nothing on INV-0040.");
  type("What it is for", "Not delivered");
  make();
  await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/money/cr1"));
  expect(credit).toHaveBeenCalledWith({ id: "i1", netCents: null, reason: "Not delivered" });
});

test("a part is typed before tax, and says what it comes to with tax and what is then owed", async () => {
  show();
  type("How much", "part");
  type("Amount before tax", "200");
  expect(words()).toContain("$220 with 10% tax.");
  expect(words()).toContain("Harbor Dental then owes $880 on INV-0040.");
  make();
  await vi.waitFor(() => expect(credit).toHaveBeenCalledWith({ id: "i1", netCents: 20_000, reason: "" }));
});

test("on a paid invoice it says what has to go back, and that no card is refunded", () => {
  show({ balanceCents: 0 });
  expect(words()).toContain("you then owe them $1,100. No card is refunded by itself.");
});
