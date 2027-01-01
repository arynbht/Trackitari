import { describe, expect, test } from "vitest";
import { draftLabel, headline, invoiceName, lateBy, noInvoices, standing, workToBill } from "./money-words";

const usd = (cents: number, lateCents = 0) => ({ currency: "USD", cents, lateCents });

test("what there is to bill is named in one line", () => {
  const words = (minutes: number, expenses: number, repeats: number, agreed = 0) =>
    workToBill({ minutes, agreed, expenses, repeats });
  expect(words(195, 0, 0)).toBe("3:15 hours, ");
  expect(words(195, 2, 0)).toBe("3:15 hours and 2 expenses, ");
  expect(words(0, 0, 1)).toBe("1 repeating bill, ");
  expect(words(60, 0, 0, 1)).toBe("1:00 hours and 1 fixed amount, ");
  expect(words(60, 1, 2)).toBe("1:00 hours, 1 expense, and 2 repeating bills, ");
});

describe("the headline", () => {
  test("says what is owed, and how much of that is late", () => {
    expect(headline([usd(250_750, 94_000)])).toEqual({
      title: "You are owed $2,507.50,",
      attention: "and $940 of it is late.",
    });
  });

  test("ends after what is owed when none of it is late", () => {
    expect(headline([usd(156_750)])).toEqual({ title: "You are owed $1,567.50.", attention: null });
  });

  test("says all of it is late when it is", () => {
    expect(headline([usd(94_000, 94_000)]).attention).toBe("and all of it is late.");
  });

  test("says so when nobody owes anything", () => {
    expect(headline([])).toEqual({ title: "Nobody owes you anything right now.", attention: null });
  });

  test("never adds one currency to another", () => {
    expect(headline([usd(50_000, 50_000), { currency: "EUR", cents: 20_000, lateCents: 0 }])).toEqual({
      title: "You are owed $500 and €200,",
      attention: "and $500 of it is late.",
    });
  });
});

const today = "2026-12-09";
const invoice = { dueDate: "2027-01-14", paidOn: null, balanceCents: 5_000, currency: "USD" };

test.each([
  ["due", invoice, "Due Jan 14"],
  ["due", { ...invoice, dueDate: today }, "Due today"],
  ["late", { ...invoice, dueDate: "2026-11-30" }, "9 days late"],
  ["paid", { ...invoice, paidOn: "2026-12-03", balanceCents: 0 }, "Paid Dec 3"],
  ["paid", { ...invoice, paidOn: "2026-12-03", balanceCents: -3_050 }, "$30.50 to give back"],
  ["credited", { ...invoice, balanceCents: 0 }, "Credited"],
  ["credited", { ...invoice, balanceCents: -3_000 }, "$30 to give back"],
  ["canceled", invoice, "Canceled"],
  ["draft", { ...invoice, dueDate: null }, "Not sent yet"],
] as const)("a %s invoice says where it stands", (state, dates, words) => {
  expect(standing({ state, ...dates }, today)).toBe(words);
});

test("one day late is one day", () => {
  expect(lateBy("2026-12-08", today)).toBe("1 day late");
});

test("an invoice is called by its number, or a draft until it has one", () => {
  expect(invoiceName("INV-1041")).toBe("INV-1041");
  expect(invoiceName(null)).toBe("Draft");
});

test("with no invoices the next step is a draft when there is something to bill, and logging time when not", () => {
  expect(noInvoices(true)).toBe("Your first invoice starts with Draft invoice, under Ready to bill.");
  expect(noInvoices(false)).toBe("Your first invoice starts with the time you log.");
});

test("the button says whether there is a draft to open", () => {
  expect(draftLabel(false)).toBe("Draft invoice");
  expect(draftLabel(true)).toBe("Open the draft");
});
