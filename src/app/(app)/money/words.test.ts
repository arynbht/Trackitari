import { expect, test } from "vitest";
import type { InvoiceDocument } from "@/server/document";
import type { InvoiceRow } from "@/server/invoices";
import { owedHeadline, paidTooMuch, standing } from "./words";

const row = {
  number: "INV-0040",
  issueDate: "2026-11-01",
  dueDate: "2026-12-01",
  totalCents: 10_000,
  creditedCents: 0,
  balanceCents: 0,
  paidCents: 0,
  status: "paid",
  currency: "USD",
  creditFor: null,
} satisfies Partial<InvoiceRow>;
const says = (change: Partial<InvoiceRow>) => standing({ ...row, ...change }, "2026-12-09");

test("a settled invoice says whether it was paid, credited, or paid too much", () => {
  expect(says({})).toBe("Paid");
  expect(says({ creditedCents: 4000 })).toBe("Paid");
  expect(says({ creditedCents: 10_000 })).toBe("Credited in full");
  expect(says({ creditedCents: 10_000, balanceCents: -10_000 })).toBe("Paid, $100 to give back");
});

test("a credit says which invoice it is taken off", () => {
  expect(says({ status: "credit", creditFor: "INV-0031" })).toBe("Taken off INV-0031");
  expect(says({ status: "overdue" })).toBe("8 days late");
});

test("the headline counts only what is owed, not credits or what has to go back", () => {
  const rows = [
    { status: "sent", balanceCents: 5000 },
    { status: "overdue", balanceCents: 2500 },
    { status: "paid", balanceCents: -3000 },
    { status: "credit", balanceCents: 0 },
  ] as InvoiceRow[];
  expect(owedHeadline(rows, "USD")).toEqual({ title: "You are owed $75,", attention: "and $25 of it is late." });
  expect(owedHeadline(rows.slice(2), "USD")).toEqual({ title: "Nobody owes you anything right now." });
});

test("what has to go back is what was paid over what is owed, or all of it on a void invoice", () => {
  const back = (change: Partial<InvoiceDocument>) => paidTooMuch(change as InvoiceDocument);
  expect(back({ status: "paid", paidCents: 10_000, balanceCents: -4000 })).toBe(4000);
  expect(back({ status: "void", paidCents: 10_000, balanceCents: 0 })).toBe(10_000);
  expect(back({ status: "sent", paidCents: 0, balanceCents: 10_000 })).toBe(0);
});

test("a payment that landed on a void invoice shows in the list", () => {
  expect(says({ status: "void" })).toBe("Void, was dated Nov 1");
  expect(says({ status: "void", paidCents: 10_000 })).toBe("Void, $100 to give back");
});
