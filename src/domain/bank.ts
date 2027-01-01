import { localeOf } from "./locale";

/** What a bank asks for in each country, how it is checked and how it is printed. */

export type Bank = {
  /** Two letters, or empty when not chosen. */
  country: string;
  accountName: string;
  bankName: string;
  /** A routing number, a sort code, a BIC: whatever finds the bank there. */
  bankCode: string;
  /** An account number or an IBAN. */
  accountNumber: string;
  accountType: string;
  extra: string;
};

export type BankNumber = {
  label: string;
  hint?: string;
  /** Whether what was typed could be one. */
  check: (typed: string) => boolean;
  /** As it is kept. */
  keep: (typed: string) => string;
  /** As it is printed, from how it is kept. */
  print: (kept: string) => string;
  /** One sentence for when it fails the check. */
  shouldBe: string;
};

/** No account types means the country doesn't ask for one. */
export type BankFields = { bankCode: BankNumber; accountNumber: BankNumber; accountTypes: string[] };

const bare = (typed: string) => typed.replace(/[\s-]/g, "").toUpperCase();
const inFours = (kept: string) => kept.replace(/.{4}(?=.)/g, "$& ");
const asItIs = (kept: string) => kept;

type Shape = { label: string; hint?: string; pattern: RegExp; shouldBe: string; print?: (kept: string) => string };

const number = ({ pattern, print = asItIs, ...says }: Shape): BankNumber => ({
  ...says,
  print,
  keep: bare,
  check: (typed) => pattern.test(bare(typed)),
});

const freeText = (label: string): BankNumber => ({
  label,
  check: () => true,
  keep: (typed) => typed.trim(),
  print: asItIs,
  shouldBe: "",
});

const accountOf = (pattern: RegExp, digits: string, hint?: string) =>
  number({
    label: "Account number",
    hint,
    pattern,
    print: inFours,
    shouldBe: `${digits} digits.`,
  });

const account = (shortest: number, longest: number) =>
  accountOf(new RegExp(`^\\d{${shortest},${longest}}$`), `An account number is ${shortest} to ${longest}`);

const OWN: Record<string, BankFields> = {
  US: {
    bankCode: number({
      label: "Routing number",
      hint: "9 digits",
      pattern: /^\d{9}$/,
      print: (kept) => kept.replace(/(\d{3})(?=\d)/g, "$1 "),
      shouldBe: "A routing number is 9 digits.",
    }),
    accountNumber: account(4, 17),
    accountTypes: ["Business checking", "Business savings", "Checking", "Savings"],
  },
  GB: {
    bankCode: number({
      label: "Sort code",
      hint: "6 digits",
      pattern: /^\d{6}$/,
      print: (kept) => kept.replace(/(\d{2})(?=\d)/g, "$1-"),
      shouldBe: "A sort code is 6 digits, such as 12-34-56.",
    }),
    accountNumber: accountOf(/^\d{8}$/, "A UK account number is 8", "8 digits"),
    accountTypes: [],
  },
  CA: {
    bankCode: number({
      label: "Transit and institution number",
      hint: "5 digits, then 3",
      pattern: /^\d{8}$/,
      print: (kept) => `${kept.slice(0, 5)} ${kept.slice(5)}`,
      shouldBe: "A transit number is 5 digits and an institution number 3, such as 12345 003.",
    }),
    accountNumber: account(5, 12),
    accountTypes: [],
  },
  AU: {
    bankCode: number({
      label: "BSB",
      hint: "6 digits",
      pattern: /^\d{6}$/,
      print: (kept) => `${kept.slice(0, 3)}-${kept.slice(3)}`,
      shouldBe: "A BSB is 6 digits, such as 062-000.",
    }),
    accountNumber: account(5, 10),
    accountTypes: [],
  },
  IN: {
    bankCode: number({
      label: "IFSC",
      hint: "11 letters and numbers",
      pattern: /^[A-Z]{4}0[A-Z0-9]{6}$/,
      shouldBe: "An IFSC is 4 letters, a zero and 6 more letters or numbers.",
    }),
    accountNumber: account(9, 18),
    accountTypes: ["Current", "Savings"],
  },
};

const IBAN_COUNTRIES = new Set(
  (
    "AD AE AL AT AZ BA BE BG BH BR BY CH CR CY CZ DE DJ DK DO EE EG ES FI FK FO FR GE GI GL GR GT HR HU IE IL IQ IS " +
    "IT JO KW KZ LB LC LI LT LU LV LY MC MD ME MK MN MR MT MU NI NL NO OM PK PL PS PT QA RO RS RU SA SC SD SE SI SK " +
    "SM SO ST SV TL TN TR UA VA VG XK YE"
  ).split(" "),
);

/** The check digits of an IBAN: moved to the end, with letters as numbers, it leaves 1 when divided by 97. */
function ibanAddsUp(iban: string): boolean {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  let rest = 0;
  for (const character of iban.slice(4) + iban.slice(0, 4)) {
    const value = parseInt(character, 36);
    rest = (rest * (value > 9 ? 100 : 10) + value) % 97;
  }
  return rest === 1;
}

const IBAN: BankFields = {
  bankCode: number({
    label: "BIC",
    hint: "8 or 11 characters. You can leave it empty.",
    pattern: /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/,
    shouldBe: "A BIC is 8 or 11 letters and numbers, starting with 6 letters.",
  }),
  accountNumber: {
    label: "IBAN",
    keep: bare,
    check: (typed) => ibanAddsUp(bare(typed)),
    print: inFours,
    shouldBe: "Check the IBAN: it starts with two letters and two check digits, and these don't add up.",
  },
  accountTypes: [],
};

const ELSEWHERE: BankFields = {
  bankCode: freeText("Bank code or BIC"),
  accountNumber: freeText("Account number or IBAN"),
  accountTypes: [],
};

export function bankFields(country: string): BankFields {
  return OWN[country] ?? (IBAN_COUNTRIES.has(country) ? IBAN : ELSEWHERE);
}

/** What is printed on an invoice: name and value. Nothing without an account number. */
export function payLines(bank: Bank): [name: string, value: string][] {
  const { bankCode, accountNumber, accountTypes } = bankFields(bank.country);
  const printed = (field: BankNumber, typed: string) => field.print(field.keep(typed));
  const number = printed(accountNumber, bank.accountNumber);
  if (!number) return [];
  const lines: [string, string][] = [
    ["Account name", bank.accountName],
    ["Bank", bank.bankName],
    [bankCode.label, printed(bankCode, bank.bankCode)],
    [accountNumber.label, number],
    ["Account type", accountTypes.includes(bank.accountType) ? bank.accountType : ""],
  ];
  return lines.filter(([, value]) => value);
}

/** The country in a language setting such as "en-GB" or "de", or empty when it names none. */
export function countryOf(language: string): string {
  const region = localeOf(language)?.maximize().region ?? "";
  return /^[A-Z]{2}$/.test(region) ? region : "";
}
