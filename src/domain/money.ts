/** Money is whole cents. Nothing in this app holds an amount as a fraction of a dollar. */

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

/** Reads what a person types as an amount: "1,250", "$95.5". Null when it isn't one. */
export function parseMoney(text: string): number | null {
  const cleaned = text.trim().replace(/^\$/, "").replace(/,/g, "");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(cleaned)) return null;
  const [dollars, cents = ""] = cleaned.split(".");
  return Number(dollars) * 100 + Number(cents.padEnd(2, "0"));
}
