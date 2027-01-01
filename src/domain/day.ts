import { hourlyAmount } from "./money";

/** One stretch of a day, as every picture of time in the app draws it. */
export type Block = {
  id: string;
  /** `missing` is work the app saw and nobody logged. `planned` hasn't happened yet. */
  kind: "done" | "running" | "missing" | "planned";
  projectId: string | null;
  projectName: string;
  clientName: string;
  color: string;
  /** Minutes after midnight, or null when only a length was given. */
  start: number | null;
  /** What was worked, which is how wide the block stands. */
  minutes: number;
  /** What the client is charged for: the minutes, rounded up the way that was agreed. */
  chargeMinutes: number;
  billable: boolean;
  /** Zero when the time isn't billable, or has no rate yet. */
  rateCents: number;
  note: string;
  source: string;
  billed: boolean;
  /** Left out where the page didn't look it up. */
  task?: { id: string; name: string } | null;
};

/** One person's day: its blocks, and the minutes at which they made a commit. */
export type DayBlocks = { date: string; blocks: Block[]; commits: number[] };

export type Placed = Block & { from: number; to: number };

export type DayPicture = { from: number; to: number; hours: number[]; blocks: Placed[]; looseFrom: number | null };

const FIRST = 8 * 60 + 15;
const LAST = 17 * 60 + 30;
const ROOM = 15;

/** How tall every block stands, out of 1, when there are no rates to compare. */
export const EVEN = 0.7;

export const blockAmount = (block: Pick<Block, "chargeMinutes" | "rateCents">): number =>
  hourlyAmount(block.chargeMinutes, block.rateCents);

const logged = (block: Block) => block.kind === "done" || block.kind === "running";

export function dayTotals(blocks: Block[]) {
  let minutes = 0;
  let cents = 0;
  let missingCents = 0;
  let missingMinutes = 0;
  for (const block of blocks) {
    if (logged(block)) {
      minutes += block.minutes;
      cents += blockAmount(block);
    } else if (block.kind === "missing") {
      missingMinutes += block.minutes;
      missingCents += blockAmount(block);
    }
  }
  return { minutes, cents, missingCents, missingMinutes };
}

/**
 * Where each block stands on the day. A working day always looks the same width, and grows to fit
 * early or late work, or the time it is now. Time with no clock time stands after the day, in the order it was added.
 */
export function pictureOf(blocks: Block[], now: number | null = null): DayPicture {
  const timed = blocks
    .filter((b): b is Block & { start: number } => b.start !== null)
    .map((b) => ({ ...b, from: b.start, to: b.start + b.minutes }))
    .sort((a, b) => a.from - b.from);
  const loose = blocks.filter((b) => b.start === null);
  const seen = now === null ? [] : [now];
  const from = Math.min(FIRST, ...seen.map((at) => at - ROOM), ...timed.map((b) => b.from - ROOM));
  let to = Math.max(LAST, ...seen.map((at) => at + 3 * ROOM), ...timed.map((b) => b.to + ROOM));
  const hours: number[] = [];
  for (let hour = Math.ceil((from + 1) / 60) * 60; hour < to - 20; hour += 60) hours.push(hour);

  const looseFrom = loose.length ? to : null;
  const placedLoose = loose.map((b) => {
    const placed = { ...b, from: to, to: to + b.minutes };
    to = placed.to + 5;
    return placed;
  });
  return { from, to: loose.length ? to + ROOM : to, hours, blocks: [...timed, ...placedLoose], looseFrom };
}

/** How much of the picture's width an hour's name takes, and the time now with its clock. */
const NAME = 0.05;
const CLOCK = 0.065;

/**
 * The hours with room for their name: clear of the next one, of the line that shows the time it is now
 * with its clock, and of "No set time". A long day has less room for each.
 */
export function namedHours({ from, to, hours, looseFrom }: DayPicture, now: number | null): number[] {
  const width = to - from;
  const name = width * NAME;
  const every = name > 60 ? 2 : 1;
  return hours.filter(
    (hour) =>
      (hour / 60) % every === 0 &&
      (now === null || hour + name <= now || hour >= now + width * CLOCK) &&
      (looseFrom === null || hour + name <= looseFrom),
  );
}

/** Each day's blocks for a small picture, all on one scale that has room for the longest day. */
export function picturesOf(days: Block[][]): { from: number; to: number; days: Placed[][] } {
  const pictures = days.map((blocks) => pictureOf(blocks));
  return {
    from: Math.min(FIRST, ...pictures.map(({ from }) => from)),
    to: Math.max(LAST, ...pictures.map(({ to }) => to)),
    days: pictures.map(({ blocks }) => blocks),
  };
}

/** The first logged block that shares a minute with this stretch, if any. */
export function overlapWith(blocks: Block[], start: number, minutes: number, except?: string): Block | null {
  return (
    blocks.find(
      (b) =>
        logged(b) && b.id !== except && b.start !== null && b.start < start + minutes && b.start + b.minutes > start,
    ) ?? null
  );
}
