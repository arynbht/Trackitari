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

/** What someone types for a mile, such as "0.725" or "$.70", in tenths of a cent. */
export function parseMileRate(text: string): number | null {
  const match = /^\$?\s*(\d{0,2})(?:\.(\d{1,3}))?$/.exec(text.trim());
  if (!match || (!match[1] && !match[2])) return null;
  const tenths = Number(match[1] || 0) * 1000 + Number((match[2] ?? "").padEnd(3, "0"));
  return tenths > 0 ? tenths : null;
}

/** "0.725", or "0.70" when there is nothing past the cent. */
export function mileRateText(tenths: number): string {
  return (tenths / 1000).toFixed(tenths % 10 ? 3 : 2);
}
