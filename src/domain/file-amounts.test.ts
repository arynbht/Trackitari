import { expect, it } from "vitest";
import { currencyIn, decimalMark, isCurrency, readFileAmount } from "./file-amounts";

it.each([
  ["120", 12000],
  ["95.5", 9550],
  ["1,234.50", 123450],
  ["$1,234", 123400],
  ["80,00", 8000],
  ["1.234,50 €", 123450],
  ["EUR 1 234,50", 123450],
  ["1'234.50", 123450],
  ["1.234.567,8", 123456780],
  ["33.3333", 3333],
  ["0.00", 0],
  ["0.125", 13],
  ["0,500", 50],
])("reads %s as an amount", (text, cents) => {
  expect(readFileAmount(text, null)).toBe(cents);
});

it.each(["", "-5", "a lot", "1,2,3", "1.23.45", "12,34.5", "1.234.50"])("says %s isn't one", (text) => {
  expect(readFileAmount(text, null)).toBeNull();
});

it("knows from the other cells whether 1.234 is a thousand or a little over one", () => {
  expect(readFileAmount("1.234", decimalMark(["1.234", "80"]))).toBe(123400);
  expect(readFileAmount("1.234", decimalMark(["1.234", "80,50"]))).toBe(123400);
  expect(readFileAmount("1.234", decimalMark(["1.234", "80.50"]))).toBe(123);
  expect(readFileAmount("1,234", decimalMark(["1,234", "80,5"]))).toBe(123);
  expect(readFileAmount("1.234", decimalMark(["1.234", "0.333"]))).toBe(123);
  expect(readFileAmount("1,234", decimalMark(["1,234", "33,3333"]))).toBe(123);
});

it("finds the currency in a heading, a cell or a column of its own", () => {
  expect(currencyIn("Billable Rate (USD)")).toBe("USD");
  expect(currencyIn("United States Dollar - USD")).toBe("USD");
  expect(currencyIn("80,00 €")).toBe("EUR");
  expect(currencyIn("$80")).toBe("$");
  expect(currencyIn("Amount excl. VAT")).toBeNull();
});

it("takes a dollar sign for the dollars the person bills in", () => {
  expect(isCurrency("$", "CAD")).toBe(true);
  expect(isCurrency("$", "EUR")).toBe(false);
  expect(isCurrency("USD", "CAD")).toBe(false);
  expect(isCurrency("Euro", "EUR")).toBe(true);
});
