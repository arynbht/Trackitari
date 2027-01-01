import { describe, expect, it, test } from "vitest";
import { lastWorkDay, monthToBill, nextReminder, reminderEmail, type RemindedInvoice } from "./reminder";

describe("the next reminder", () => {
  const due = "2026-12-10";
  const first = { kind: "first", on: "2026-12-11" } as const;
  const second = { kind: "second", on: "2026-12-18" } as const;

  it("is a friendly note from three days before, once", () => {
    expect(nextReminder(due, [], "2026-12-06")).toBeNull();
    expect(nextReminder(due, [], "2026-12-07")).toEqual({ kind: "soon", ready: true });
    expect(nextReminder(due, [], "2026-12-10")).toEqual({ kind: "soon", ready: true });
    expect(nextReminder(due, [{ kind: "soon", on: "2026-12-07" }], "2026-12-09")).toEqual({
      kind: "soon",
      ready: false,
    });
  });

  it("is the first from the day after it was due, whether or not a note was written before", () => {
    expect(nextReminder(due, [], "2026-12-11")).toEqual({ kind: "first", ready: true });
    expect(nextReminder(due, [{ kind: "soon", on: "2026-12-10" }], "2026-12-11")).toEqual({
      kind: "first",
      ready: true,
    });
  });

  it("gives the client a week to answer before the second, and another before the last", () => {
    expect(nextReminder(due, [first], "2026-12-17")).toEqual({ kind: "second", ready: false });
    expect(nextReminder(due, [first], "2026-12-18")).toEqual({ kind: "second", ready: true });
    expect(nextReminder(due, [first, second], "2026-12-24")).toEqual({ kind: "last", ready: false });
    expect(nextReminder(due, [first, second], "2026-12-25")).toEqual({ kind: "last", ready: true });
  });

  it("stays the last one after that", () => {
    const last = { kind: "last", on: "2026-12-25" } as const;
    expect(nextReminder(due, [first, second, last], "2027-01-02")?.kind).toBe("last");
  });
});

describe("the email", () => {
  const bill: RemindedInvoice = {
    printedNumber: "INV-0042",
    fromName: "Pike & Sons",
    totalCents: 94_000,
    balanceCents: 94_000,
    currency: "USD",
    dueDate: "2026-11-30",
    written: [],
  };
  const today = "2026-12-09";
  const read = (...[invoice, kind]: [RemindedInvoice, "soon" | "first" | "second" | "last"]) => {
    const [to = "", query = ""] = reminderEmail(invoice, kind, "hello@marsh.example", today).split("?");
    const [subject = "", body = ""] = query.split("&").map((pair) => decodeURIComponent(pair.split("=")[1] ?? ""));
    return { to, subject, body };
  };

  it("goes to the client, with the number, the amount, the due day and the reference, and is signed", () => {
    for (const kind of ["soon", "first", "second", "last"] as const) {
      const { to, subject, body } = read(bill, kind);
      expect(to).toBe("mailto:hello@marsh.example");
      expect(subject).toContain("INV-0042");
      for (const part of ["INV-0042", "It comes to $940.", "Nov 30, 2026", "reference Invoice INV-0042"]) {
        expect(body).toContain(part);
      }
      expect(body.endsWith("Thank you,\r\nPike & Sons")).toBe(true);
      expect(body).not.toMatch(/!|immediately|legal|fee/);
    }
  });

  it("asks for what is left after a part payment", () => {
    expect(read({ ...bill, balanceCents: 40_000 }, "first").body).toContain("$400 of $940 is still to pay.");
  });

  it("says in the second one when the first was written, and in the last one until when they have", () => {
    const written = [{ kind: "first", on: "2026-12-01" } as const];
    expect(read({ ...bill, written }, "second").body).toContain("I wrote to you on Dec 1, 2026 about invoice");
    expect(read({ ...bill, written }, "last").body).toContain("9 days ago. It comes to $940.");
    expect(read({ ...bill, written }, "last").body).toContain("Please pay it by Dec 16, 2026");
  });
});

test("a month's hours are asked about on its last day and for a week after it", () => {
  expect(monthToBill("2026-12-30")).toBeNull();
  expect(monthToBill("2026-12-31")).toEqual({ lastDay: "2026-12-31", over: false });
  expect(monthToBill("2027-01-01")).toEqual({ lastDay: "2026-12-31", over: true });
  expect(monthToBill("2027-01-07")).toEqual({ lastDay: "2026-12-31", over: true });
  expect(monthToBill("2027-01-08")).toBeNull();
  expect(monthToBill("2028-02-28")).toBeNull();
  expect(monthToBill("2028-02-29")).toEqual({ lastDay: "2028-02-29", over: false });
});

test("the last day worked is the newest one before today that the person works on", () => {
  // December 9, 2026 is a Wednesday.
  expect(lastWorkDay("2026-12-09", "12345")).toBe("2026-12-08");
  expect(lastWorkDay("2026-12-07", "12345")).toBe("2026-12-04");
  expect(lastWorkDay("2026-12-07", "12347")).toBe("2026-12-06");
  expect(lastWorkDay("2026-12-09", "3")).toBe("2026-12-02");
  expect(lastWorkDay("2026-12-09", "")).toBeNull();
});
