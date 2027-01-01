import { expect, test } from "vitest";
import { estimateEmail } from "./estimate-email";

const estimate = {
  number: 101,
  title: "Spring menu",
  from: { name: "Pike Software" },
  totalCents: 180_000,
  totalToCents: 180_000,
  taxBasisPoints: 0,
  lines: [{ optional: false }],
  currency: "USD",
  validUntil: "2027-01-15",
};

const textOf = (address: string) => decodeURIComponent(address);

test("the email names the estimate, what it comes to and how long it holds", () => {
  const said = textOf(estimateEmail(estimate, "hello@marsh.example"));
  expect(said).toContain("mailto:hello@marsh.example?subject=Estimate 101 from Pike Software: Spring menu");
  expect(said).toContain("Attached is estimate 101 for Spring menu. It comes to $1,800. It holds until Jan 15, 2027.");
});

test("an estimate with no last day says nothing about one", () => {
  expect(textOf(estimateEmail({ ...estimate, validUntil: null }, ""))).not.toContain("holds until");
});

test("a range, tax and optional parts are said", () => {
  const more = { totalToCents: 240_000, taxBasisPoints: 825, lines: [{ optional: true }] };
  const said = textOf(estimateEmail({ ...estimate, ...more }, ""));
  expect(said).toContain("It comes to $1,800 to $2,400, tax included.");
  expect(said).toContain("Some parts are optional and priced apart, so tell me which of those you would like.");
});
