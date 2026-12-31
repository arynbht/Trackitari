import { EVEN } from "./day";

/** What one person did in one week at one rate. */
export type WeekWork = { week: string; userId: string; name: string; minutes: number; rateCents: number };

export type SkyBlock = {
  key: string;
  name: string;
  /** The Monday it starts on, or the first of the month once a project is too long for weeks. */
  from: string;
  minutes: number;
  /** Hundredths of the picture's width. */
  left: number;
  width: number;
  /** Out of 1, the highest rate on the project. */
  tall: number;
  /** Which person it is, the one with the most time first. */
  shade: number;
};

type Stretch = { left: number; width: number; minutes: number };

export type ProjectSky = {
  by: "week" | "month";
  blocks: SkyBlock[];
  ticks: { minutes: number; left: number }[];
  /** What is left of the budget. */
  rest: Stretch | null;
  /** What the unfinished tasks need past the budget, or past the work so far when there is none. */
  ahead: Stretch | null;
  /** Where the budget ends, when the picture goes past it. */
  limit: number | null;
  warn: number | null;
};

type Wanted = {
  work: WeekWork[];
  /** Null without a budget. */
  limitMinutes: number | null;
  stillMinutes: number;
  warnMinutes?: number | null;
  /** Every block stands as tall, for someone who isn't shown rates. */
  even?: boolean;
};

const MOST_WEEKS = 30;
const STEPS = [15, 30, 60, 120, 240, 480, 960, 1440, 2400, 4800, 9600, 24000, 48000];

/** The hours of a project side by side, against what was agreed. */
export function projectSky({ work, limitMinutes, stillMinutes, warnMinutes, even }: Wanted): ProjectSky | null {
  const used = work.reduce((sum, { minutes }) => sum + minutes, 0);
  const agreed = limitMinutes ?? used;
  const whole = Math.max(agreed, used + stillMinutes);
  if (!whole) return null;
  const at = (minutes: number) => (minutes / whole) * 100;
  const stretch = (from: number, to: number): Stretch | null =>
    to > from ? { left: at(from), width: at(to - from), minutes: to - from } : null;
  const by = new Set(work.map(({ week }) => week)).size > MOST_WEEKS ? "month" : "week";
  const limit = limitMinutes !== null && whole > limitMinutes ? at(limitMinutes) : null;
  const warn = warnMinutes && warnMinutes < whole ? at(warnMinutes) : null;
  return {
    by,
    blocks: blocksOf(by === "month" ? byMonth(work) : work, whole, even),
    ticks: ticksOf(whole, [limit, warn]),
    rest: stretch(used, agreed),
    ahead: stretch(Math.max(used, agreed), whole),
    limit,
    warn,
  };
}

function byMonth(work: WeekWork[]): WeekWork[] {
  const months = new Map<string, WeekWork>();
  for (const row of work) {
    const week = `${row.week.slice(0, 7)}-01`;
    const key = `${week} ${row.userId} ${row.rateCents}`;
    months.set(key, { ...row, week, minutes: row.minutes + (months.get(key)?.minutes ?? 0) });
  }
  return [...months.values()];
}

function blocksOf(work: WeekWork[], whole: number, even = false): SkyBlock[] {
  const totals = new Map<string, number>();
  for (const { userId, minutes } of work) totals.set(userId, (totals.get(userId) ?? 0) + minutes);
  const people = [...totals].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1)).map(([userId]) => userId);
  const highest = Math.max(...work.map(({ rateCents }) => rateCents));
  const inOrder = [...work].sort(
    (a, b) =>
      a.week.localeCompare(b.week) || people.indexOf(a.userId) - people.indexOf(b.userId) || b.rateCents - a.rateCents,
  );
  let before = 0;
  return inOrder.map(({ week, userId, name, minutes, rateCents }) => {
    const left = (before / whole) * 100;
    before += minutes;
    return {
      key: `${week} ${userId} ${rateCents}`,
      name,
      from: week,
      minutes,
      left,
      width: (minutes / whole) * 100,
      tall: even || !highest ? EVEN : Math.max(0.2, rateCents / highest),
      shade: people.indexOf(userId),
    };
  });
}

/** A few round numbers of hours. One that would sit under a line's own words is left out. */
function ticksOf(whole: number, lines: (number | null)[]) {
  const step = STEPS.find((size) => whole / size <= 6) ?? Math.ceil(whole / 6 / 60) * 60;
  const ticks = [];
  for (let minutes = 0; minutes < whole; minutes += step) {
    const left = (minutes / whole) * 100;
    if (left < 92 && !lines.some((line) => line !== null && left > line - 9 && left < line + 14)) {
      ticks.push({ minutes, left });
    }
  }
  return ticks;
}
