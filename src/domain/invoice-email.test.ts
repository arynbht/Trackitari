import { expect, test } from "vitest";
import { creditEmail, invoiceEmail, type EmailedInvoice } from "./invoice-email";

const bill: EmailedInvoice = {
  printedNumber: "1042",
  state: "due",
  from: { name: "Pike Software" },
  to: { name: "Harbor Dental" },
  totalCents: 237_000,
  balanceCents: 237_000,
  currency: "USD",
  dueDate: "2027-01-14",
};

/** The address as a mail app reads it. A "+" is a plus there, not a space. */
function opened(address: string) {
  const [, to = "", query = ""] = /^mailto:([^?]*)\?(.*)$/.exec(address) ?? [];
  const pairs = query.split("&").map((pair): [string, string] => {
    const [name = "", value = ""] = pair.split("=");
    return [name, decodeURIComponent(value)];
  });
  return { to: decodeURIComponent(to), fields: Object.fromEntries(pairs) };
}

const bodyOf = (more: Partial<EmailedInvoice>) => opened(invoiceEmail({ ...bill, ...more }, "")).fields.body ?? "";

test("the email goes to the client, names the invoice and the business, and says what is owed and by when", () => {
  const { to, fields } = opened(invoiceEmail(bill, "accounts@harbordental.example"));
  expect(invoiceEmail(bill, "accounts@harbordental.example")).toContain("mailto:accounts@harbordental.example?");
  expect(to).toBe("accounts@harbordental.example");
  expect(fields).toEqual({
    subject: "Invoice 1042 from Pike Software",
    body: [
      "Hello,",
      "",
      "Attached is invoice 1042 for Harbor Dental. $2,370 is due by Jan 14, 2027. Please put the reference Invoice 1042 on your payment.",
      "",
      "Thank you,",
      "Pike Software",
    ].join("\r\n"),
  });
});

test("names with signs, quotes and line breaks arrive as they are", () => {
  const from = `Pike & Sons? 100% "Software"\nLtd`;
  const to = `A&B=C #1 + 'Dental'\r\nGroup`;
  const { fields, to: address } = opened(
    invoiceEmail({ ...bill, from: { name: from }, to: { name: to } }, "a+b&c@x.example"),
  );
  expect(address).toBe("a+b&c@x.example");
  expect(Object.keys(fields)).toEqual(["subject", "body"]);
  expect(fields.subject).toBe(`Invoice 1042 from ${from}`);
  expect(fields.body).toContain(`for ${to}.`);
  expect(fields.body?.endsWith(from)).toBe(true);
});

test("a client without an email gets nobody in To", () => {
  expect(invoiceEmail(bill, "")).toMatch(/^mailto:\?subject=/);
});

test("a part payment asks for what is left", () => {
  expect(bodyOf({ balanceCents: 137_000 })).toContain("$1,370 of $2,370 is still to pay. It is due by Jan 14, 2027.");
});

test("a late invoice says when it was due", () => {
  expect(bodyOf({ state: "late" })).toContain("$2,370 was due by Jan 14, 2027.");
});

test("a paid invoice asks for nothing", () => {
  const body = bodyOf({ state: "paid", balanceCents: 0 });
  expect(body).toContain("It comes to $2,370 and is paid.");
  expect(body).not.toMatch(/due|reference/);
});

test("a credited invoice asks for nothing", () => {
  const body = bodyOf({ state: "credited", balanceCents: 0 });
  expect(body).toContain("It came to $2,370 and is credited in full.");
  expect(body).not.toMatch(/due|reference/);
});

test("a credit's email says what it takes off which invoice", () => {
  const credit = { ...bill, printedNumber: "INV-1043", totalCents: 5_000, creditFor: { printedNumber: "INV-1042" } };
  const { fields } = opened(creditEmail(credit, "a@x.example"));
  expect(fields.subject).toBe("Credit INV-1043 from Pike Software");
  expect(fields.body).toContain("Attached is credit INV-1043 for Harbor Dental. It takes $50 off invoice INV-1042.");
});
