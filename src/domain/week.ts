import { z } from "zod";
import { dayTotals, type Block, type DayBlocks } from "./day";
import { formatMoney } from "./money";
import { formatDate, formatMinutes, weekStart } from "./time";

/** One project on one day: the time logged and the entries that make it up. */
export type Cell = { date: string; minutes: number; blocks: Block[] };

export type ProjectWeek = {
  projectId: string | null;
  projectName: string;
  clientName: string;
  color: string;
  cells: Cell[];
  minutes: number;
  cents: number;
};

export type Week = {
  rows: ProjectWeek[];
  days: { date: string; minutes: number }[];
  minutes: number;
  cents: number;
};

/** Before this, local clock times can't be worked out, so a week that old is a bad one. */
const EARLIEST = "1970-01-01";

const logged = (block: Block) => block.kind === "done" || block.kind === "running";

function projectWeek(days: DayBlocks[], projectId: string | null): ProjectWeek[] {
  const cells = days.map(({ date, blocks }) => {
    const mine = blocks.filter((b) => b.projectId === projectId);
    return { date, minutes: dayTotals(mine).minutes, blocks: mine };
  });
  const blocks = cells.flatMap((cell) => cell.blocks);
  const [first] = blocks;
  if (!first) return [];
  const { projectName, clientName, color } = first;
  const { minutes, cents } = dayTotals(blocks);
  return [{ projectId, projectName, clientName, color, cells, minutes, cents }];
}

/** A week project by project. Only logged time counts, added up the way Today adds it. */
export function weekGrid(days: DayBlocks[]): Week {
  const done = days.map((day) => ({ ...day, blocks: day.blocks.filter(logged) }));
  const all = done.flatMap((day) => day.blocks);
  const rows = [...new Set(all.map((b) => b.projectId))]
    .flatMap((projectId) => projectWeek(done, projectId))
    .sort((a, b) => a.clientName.localeCompare(b.clientName) || a.projectName.localeCompare(b.projectName));
  const { minutes, cents } = dayTotals(all);
  return {
    rows,
    days: done.map(({ date, blocks }) => ({ date, minutes: dayTotals(blocks).minutes })),
    minutes,
    cents,
  };
}

/** The Monday of the week to show for `?week=`. Anything but a past or present date means this week. */
export function weekFrom(param: unknown, today: string): string {
  const thisWeek = weekStart(today);
  const asked = z.iso.date().safeParse(param);
  if (!asked.success || asked.data < EARLIEST) return thisWeek;
  const monday = weekStart(asked.data);
  return monday > thisWeek ? thisWeek : monday;
}

export function weekHeadline(
  { minutes, cents }: Pick<Week, "minutes" | "cents">,
  monday: string,
  today: string,
  currency: string,
): string {
  const when = monday === weekStart(today) ? "this week" : `the week of ${formatDate(monday)}`;
  if (!minutes) return `Nothing logged ${when}.`;
  const worth = cents ? `, worth ${formatMoney(cents, currency)}` : "";
  return `${formatMinutes(minutes)} ${when}${worth}.`;
}
