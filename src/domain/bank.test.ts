import { describe, expect, test } from "vitest";
import { bankFields, countryOf, payLines, type Bank } from "./bank";

const NOTHING: Bank = {
  country: "US",
  accountName: "",
  bankName: "",
  bankCode: "",
  accountNumber: "",
  accountType: "",
  extra: "",
};

describe("what a bank asks for", () => {
  test.each([
    ["US", "Routing number", "123456789", "12345678"],
    ["GB", "Sort code", "12-34-56", "1234567"],
    ["CA", "Transit and institution number", "12345-003", "12345"],
    ["AU", "BSB", "062 000", "06200"],
    ["IN", "IFSC", "hdfc0001234", "HDFC1001234"],
    ["DE", "BIC", "COBADEFFXXX", "COBA"],
  ])("%s asks for the %s and checks it", (country, label, right, wrong) => {
    const { bankCode } = bankFields(country);
    expect(bankCode.label).toBe(label);
    expect(bankCode.check(right)).toBe(true);
    expect(bankCode.check(wrong)).toBe(false);
  });

  test("a British account number is 8 digits", () => {
    const { accountNumber } = bankFields("GB");
    expect(accountNumber.check("1234 5678")).toBe(true);
    expect(accountNumber.check("1234567")).toBe(false);
  });

  test("an IBAN must have the right check digits", () => {
    const { accountNumber } = bankFields("DE");
    expect(accountNumber.label).toBe("IBAN");
    expect(accountNumber.check("de89 3704 0044 0532 0130 00")).toBe(true);
    expect(accountNumber.check("GB82-WEST-1234-5698-7654-32")).toBe(true);
    expect(accountNumber.check("DE88 3704 0044 0532 0130 00")).toBe(false);
    expect(accountNumber.check("3704 0044 0532 0130 00")).toBe(false);
  });

  test("anywhere else both are free text", () => {
    const { bankCode, accountNumber } = bankFields("JP");
    expect([bankCode.label, accountNumber.label]).toEqual(["Bank code or BIC", "Account number or IBAN"]);
    expect(bankCode.check("anything 1/2")).toBe(true);
    expect(accountNumber.check("anything 1/2")).toBe(true);
  });

  test("only some countries have an account type", () => {
    expect(bankFields("US").accountTypes).toContain("Business checking");
    expect(bankFields("GB").accountTypes).toEqual([]);
  });
});

describe("what is printed", () => {
  const filled: Bank = {
    country: "US",
    accountName: "Pike Software",
    bankName: "First Example Bank",
    bankCode: "000-000-000",
    accountNumber: "00001234",
    accountType: "Business checking",
    extra: "Checks go to the address above",
  };

  test("the lines are in the order of the invoice, with digits grouped", () => {
    expect(payLines(filled)).toEqual([
      ["Account name", "Pike Software"],
      ["Bank", "First Example Bank"],
      ["Routing number", "000 000 000"],
      ["Account number", "0000 1234"],
      ["Account type", "Business checking"],
    ]);
  });

  test.each([
    ["GB", "123456", "12345678", "12-34-56", "1234 5678"],
    ["AU", "062000", "123456789", "062-000", "1234 5678 9"],
    ["CA", "12345003", "1234567", "12345 003", "1234 567"],
    ["DE", "cobadeffxxx", "de89370400440532013000", "COBADEFFXXX", "DE89 3704 0044 0532 0130 00"],
    ["JP", "ab 12", "99-88 77", "ab 12", "99-88 77"],
  ])("numbers in %s are grouped to read easily", (country, bankCode, accountNumber, code, number) => {
    const lines = payLines({ ...NOTHING, country, bankCode, accountNumber });
    expect(lines.map(([, value]) => value)).toEqual([code, number]);
  });

  test("only what was filled in is printed, and no account type where there is none", () => {
    const lines = payLines({ ...NOTHING, country: "GB", accountNumber: "12345678", accountType: "Savings" });
    expect(lines).toEqual([["Account number", "1234 5678"]]);
  });

  test("nothing is printed without an account number", () => {
    expect(payLines({ ...filled, accountNumber: "" })).toEqual([]);
  });
});

test("the country is read from the computer's language", () => {
  expect(countryOf("en-GB")).toBe("GB");
  expect(countryOf("de")).toBe("DE");
  expect(countryOf("es-419")).toBe("");
  // What a Linux computer with no language chosen reports.
  expect(countryOf("C")).toBe("");
});
