/** Money is whole cents. Nothing in this app holds an amount as a fraction of a dollar. */

/** Currencies with no hundredths, or with thousandths. Amounts are kept in hundredths, so these can't be used. */
const NOT_IN_HUNDREDTHS =
  "BHD BIF CLF CLP DJF GNF IQD ISK JOD JPY KMF KRW KWD LYD MGA MRU OMR PYG RWF TND UGX UYI UYW VND VUV XAF XOF XPF".split(
    " ",
  );

/** The currencies a workspace can use. The database refuses the same ones. */
export const CURRENCIES = Intl.supportedValuesOf("currency").filter((code) => !NOT_IN_HUNDREDTHS.includes(code));

export function formatMoney(cents: number, currency = "USD"): string {
  const whole = cents % 100 === 0;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(cents / 100);
}

/** The low and the high end of a price. They are the same when it isn't a range. */
export type Ends = { from: number; to: number };

/** "$1,200 to $1,600", or only "$1,200". */
export const formatRange = ({ from, to }: Ends, currency: string): string =>
  from === to ? formatMoney(from, currency) : `${formatMoney(from, currency)} to ${formatMoney(to, currency)}`;

/** What some minutes at an hourly rate come to. The database checks the same sum. */
export function hourlyAmount(minutes: number, rateCents: number): number {
  return Math.round((minutes * rateCents) / 60);
}

/** Minutes rounded up to a client's step, such as 15. The database rounds the same way when time is logged. */
export const roundUp = (minutes: number, step: number | null): number =>
  step ? Math.ceil(minutes / step) * step : minutes;

/** Reads what a person types as an amount: "1,250", "$95.5". Null when it isn't one. */
export function parseMoney(text: string): number | null {
  const cleaned = text.trim().replace(/^\$/, "").replace(/,/g, "");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(cleaned)) return null;
  const [dollars, cents = ""] = cleaned.split(".");
  return Number(dollars) * 100 + Number(cents.padEnd(2, "0"));
}
