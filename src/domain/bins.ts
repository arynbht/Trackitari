import { addDays, daysBetween, weekStart } from "./time";

export type Earned = { date: string; clientId: string; clientName: string; color: string; cents: number };

export type Bin = { from: string; cents: number; parts: Omit<Earned, "date">[] };

export type BinSize = "day" | "week" | "month";

/** How a period is cut up so its picture has about 7 to 31 columns. */
export function binSize(from: string, to: string): BinSize {
  const days = daysBetween(from, to) + 1;
  return days <= 31 ? "day" : days <= 100 ? "week" : "month";
}

const START: Record<BinSize, (date: string) => string> = {
  day: (date) => date,
  week: weekStart,
  month: (date) => `${date.slice(0, 7)}-01`,
};

/** What each day, week or month earned, client by client, with a column for the empty ones too. */
export function earningBins(rows: Earned[], from: string, to: string): Bin[] {
  const startOf = START[binSize(from, to)];
  const bins = new Map<string, Bin>();
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const start = startOf(date);
    if (!bins.has(start)) bins.set(start, { from: start, cents: 0, parts: [] });
  }
  for (const { date, ...row } of rows) {
    const bin = bins.get(startOf(date));
    if (!bin) continue;
    bin.cents += row.cents;
    const part = bin.parts.find((p) => p.clientId === row.clientId);
    if (part) part.cents += row.cents;
    else bin.parts.push({ ...row });
  }
  // The same client is always in the same place, so a colour can be followed across the picture.
  for (const { parts } of bins.values()) parts.sort((a, b) => (a.clientName < b.clientName ? -1 : 1));
  return [...bins.values()];
}
