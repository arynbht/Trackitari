import { EVEN } from "./day";

/** What was done in one week at one rate. */
export type WeekWork = { week: string; minutes: number; rateCents: number };

export type SkyBlock = {
  key: string;
  /** The Monday it starts on, or the first of the month once a project is too long for weeks. */
  from: string;
  minutes: number;
  /** Hundredths of the picture's width. */
  left: number;
  width: number;
  /** Out of 1, the highest rate on the project. */
  tall: number;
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
};

type Wanted = {
  work: WeekWork[];
  /** Null without a budget. */
  limitMinutes: number | null;
  stillMinutes: number;
};

const MOST_WEEKS = 30;
const STEPS = [15, 30, 60, 120, 240, 480, 960, 1440, 2400, 4800, 9600, 24000, 48000];

/** The hours of a project side by side, against what was agreed. */
export function projectSky({ work, limitMinutes, stillMinutes }: Wanted): ProjectSky | null {
  const used = work.reduce((sum, { minutes }) => sum + minutes, 0);
  const agreed = limitMinutes ?? used;
  const whole = Math.max(agreed, used + stillMinutes);
  if (!whole) return null;
  const at = (minutes: number) => (minutes / whole) * 100;
  const stretch = (from: number, to: number): Stretch | null =>
    to > from ? { left: at(from), width: at(to - from), minutes: to - from } : null;
  const by = new Set(work.map(({ week }) => week)).size > MOST_WEEKS ? "month" : "week";
  const limit = limitMinutes !== null && whole > limitMinutes ? at(limitMinutes) : null;
  return {
    by,
    blocks: blocksOf(by === "month" ? byMonth(work) : work, whole),
    ticks: ticksOf(whole, limit),
    rest: stretch(used, agreed),
    ahead: stretch(Math.max(used, agreed), whole),
    limit,
  };
}

function byMonth(work: WeekWork[]): WeekWork[] {
  const months = new Map<string, WeekWork>();
  for (const row of work) {
    const week = `${row.week.slice(0, 7)}-01`;
    const key = `${week} ${row.rateCents}`;
    months.set(key, { ...row, week, minutes: row.minutes + (months.get(key)?.minutes ?? 0) });
  }
  return [...months.values()];
}

function blocksOf(work: WeekWork[], whole: number): SkyBlock[] {
  const highest = Math.max(...work.map(({ rateCents }) => rateCents));
  const inOrder = [...work].sort((a, b) => a.week.localeCompare(b.week) || b.rateCents - a.rateCents);
  let before = 0;
  return inOrder.map(({ week, minutes, rateCents }) => {
    const left = (before / whole) * 100;
    before += minutes;
    return {
      key: `${week} ${rateCents}`,
      from: week,
      minutes,
      left,
      width: (minutes / whole) * 100,
      tall: !highest ? EVEN : Math.max(0.2, rateCents / highest),
    };
  });
}

/** A few round numbers of hours. One that would sit under the limit's own words is left out. */
function ticksOf(whole: number, limit: number | null) {
  const step = STEPS.find((size) => whole / size <= 6) ?? Math.ceil(whole / 6 / 60) * 60;
  const ticks = [];
  for (let minutes = 0; minutes < whole; minutes += step) {
    const left = (minutes / whole) * 100;
    if (left < 92 && (limit === null || left <= limit - 9 || left >= limit + 14)) {
      ticks.push({ minutes, left });
    }
  }
  return ticks;
}
