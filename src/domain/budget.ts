import { formatMoney, hourlyAmount } from "./money";
import { formatMinutes } from "./time";

/** What was agreed for a project. A price is what the client pays, however long it takes. */
export type Budget =
  | { kind: "none" }
  | { kind: "hours"; minutes: number; every: "once" | "month" }
  | { kind: "money"; cents: number; every: "once" | "month" }
  | { kind: "price"; cents: number };

export type TaskWork = {
  estimateMinutes: number | null;
  /** All the time ever put into it, whatever period the budget is for. */
  minutes: number;
  done: boolean;
  /** What an hour of whoever is on it is billed at. */
  rateCents: number;
};

export type ProjectWork = {
  name: string;
  /** Archived, so nothing more is coming. */
  finished: boolean;
  budget: Budget;
  /** What counts against the budget: this month for a monthly one, and everything for any other. */
  minutes: number;
  /** Hours at their rate, and the expenses the client pays back. */
  cents: number;
  /** The part of `cents` that is for expenses. */
  expenseCents: number;
  /** All the time ever logged. */
  allMinutes: number;
  /** What an hour on it is usually billed at, or zero when nobody has said. */
  rateCents: number;
  tasks: TaskWork[];
};

export type Headline = {
  title: string;
  /** What needs attention, or nothing. */
  attention?: string;
  /** Where the warning comes from, and what it can't know. */
  because?: string;
};

export type Still = {
  minutes: number;
  cents: number;
  /** Unfinished tasks nobody has put a length on. */
  unguessed: number;
  /** Unfinished tasks that have already taken longer than was guessed. */
  past: number;
};

/** What the unfinished tasks still need, by their own estimates. */
export function stillToDo(tasks: TaskWork[]): Still {
  const still: Still = { minutes: 0, cents: 0, unguessed: 0, past: 0 };
  for (const { estimateMinutes, minutes, done, rateCents } of tasks) {
    if (done) continue;
    if (estimateMinutes === null) still.unguessed += 1;
    else if (minutes >= estimateMinutes) still.past += 1;
    else {
      still.minutes += estimateMinutes - minutes;
      still.cents += hourlyAmount(estimateMinutes - minutes, rateCents);
    }
  }
  return still;
}

type Standing = {
  limit: number;
  /** Below zero once the budget is gone. */
  left: number;
  /** How far past the budget it ends up when the unfinished tasks take what was guessed. */
  heading: number;
  say: (amount: number) => string;
  when: string;
};

/** A project against its hours or dollars. Null when it has neither. */
export function standingOf(work: ProjectWork, currency: string): Standing | null {
  const { budget } = work;
  if (budget.kind !== "hours" && budget.kind !== "money") return null;
  const still = stillToDo(work.tasks);
  const inHours = budget.kind === "hours";
  const limit = inHours ? budget.minutes : budget.cents;
  const left = limit - (inHours ? work.minutes : work.cents);
  return {
    limit,
    left,
    heading: Math.max(0, (inHours ? still.minutes : still.cents) - left),
    say: inHours ? formatMinutes : (cents) => formatMoney(cents, currency),
    when: budget.every === "month" ? " this month" : "",
  };
}

/** The sentence at the top of a project: how much is left, and an honest warning when that won't be enough. */
export function projectHeadline(work: ProjectWork, currency: string): Headline {
  if (work.finished) return finishedHeadline(work, currency);
  if (work.budget.kind === "price") return priceHeadline(work, work.budget.cents, currency);
  const because = becauseOf(work, currency);
  const standing = standingOf(work, currency);
  if (standing) return { ...againstBudget(work.name, standing), because };
  const title = work.minutes
    ? `${work.name} has ${formatMinutes(work.minutes)} logged.`
    : `${work.name} has no time on it yet.`;
  return { title, because };
}

function againstBudget(name: string, { limit, left, heading, say, when }: Standing): Headline {
  const over = -left;
  if (over > 0 && heading > over) {
    return {
      title: `${name} is ${say(over)} over its ${say(limit)}${when},`,
      attention: `and is heading ${say(heading)} over.`,
    };
  }
  if (over > 0) {
    return {
      title: `${name} has used ${say(limit + over)}${when},`,
      attention: `${say(over)} over its ${say(limit)}.`,
    };
  }
  const start = left ? `${name} has ${say(left)} left${when}` : `${name} has used all of its ${say(limit)}${when}`;
  return heading ? { title: `${start},`, attention: `and is heading ${say(heading)} over.` } : { title: `${start}.` };
}

const perHour = (cents: number, minutes: number) => Math.round((cents * 60) / minutes);

/** A fixed price is good news or bad news only next to the hours put in. */
function priceHeadline(work: ProjectWork, cents: number, currency: string): Headline {
  const price = formatMoney(cents, currency);
  const still = stillToDo(work.tasks);
  const start = work.minutes
    ? `${work.name} is ${price} for ${formatMinutes(work.minutes)} so far`
    : `${work.name} is ${price} with no time on it yet`;
  const whole = work.minutes + still.minutes;
  const covers = work.rateCents
    ? `At ${formatMoney(work.rateCents, currency)} an hour, the price covers ${formatMinutes(Math.floor((cents * 60) / work.rateCents))}.`
    : undefined;
  const because = [covers, becauseOf(work, currency)].filter(Boolean).join(" ") || undefined;
  if (!whole || !work.rateCents || perHour(cents, whole) >= work.rateCents) return { title: `${start}.`, because };
  const hour = `${formatMoney(perHour(cents, whole), currency)} an hour.`;
  return { title: `${start},`, attention: still.minutes ? `and is heading for ${hour}` : `which is ${hour}`, because };
}

function finishedHeadline(work: ProjectWork, currency: string): Headline {
  const { budget, name } = work;
  if (!work.allMinutes) return { title: `${name} has no time on it.` };
  const took = `${name} took ${formatMinutes(work.allMinutes)}`;
  if (budget.kind === "price") {
    return {
      title: `${took} for ${formatMoney(budget.cents, currency)}.`,
      because: `That is ${formatMoney(perHour(budget.cents, work.allMinutes), currency)} an hour.`,
    };
  }
  const standing = "every" in budget && budget.every === "once" ? standingOf(work, currency) : null;
  if (!standing) return { title: `${took}.` };
  const { left, limit, say } = standing;
  if (left < 0) return { title: `${took},`, attention: `${say(-left)} over its ${say(limit)}.` };
  return { title: `${took}, inside its ${say(limit)}.` };
}

const tasks = (count: number) => `${count} unfinished ${count === 1 ? "task" : "tasks"}`;

const forExpenses = ({ budget, expenseCents }: ProjectWork, currency: string): string | null =>
  budget.kind === "money" && expenseCents
    ? `${formatMoney(expenseCents, currency)} of what is used is for expenses the client pays back.`
    : null;

/** Where a warning comes from, and what the estimates leave out. */
function becauseOf(work: ProjectWork, currency: string): string | undefined {
  const { minutes, cents, unguessed, past } = stillToDo(work.tasks);
  const unpriced = work.budget.kind === "money" && minutes > 0 && cents === 0;
  const monthly = "every" in work.budget && work.budget.every === "month";
  const unsure = [
    unguessed ? `${tasks(unguessed)} ${unguessed === 1 ? "has" : "have"} no estimate` : null,
    past ? `${tasks(past)} ${past === 1 ? "is" : "are"} past ${past === 1 ? "its" : "their"} estimate` : null,
  ].filter(Boolean);
  const said = [
    forExpenses(work, currency),
    minutes
      ? `The unfinished tasks still need ${formatMinutes(minutes)}, by their own estimates${monthly ? ", if all of it is done this month" : ""}.`
      : null,
    unpriced ? "They have no rate, so what that costs isn't known." : null,
    unsure.length ? `${unsure.join(", and ")}, so it could need more.` : null,
  ].filter(Boolean);
  return said.join(" ") || undefined;
}

/** The one line a client's page gives a project that needs looking at. Null when it is fine. */
export function budgetWarning(work: ProjectWork, currency: string): string | null {
  const standing = work.finished ? null : standingOf(work, currency);
  if (!standing) return null;
  const { left, limit, heading, say, when } = standing;
  if (heading > Math.max(0, -left)) return `${work.name} is heading ${say(heading)} over${when}.`;
  return left < 0 ? `${work.name} is ${say(-left)} over its ${say(limit)}${when}.` : null;
}

/** How much of a budget can go before the person is told. */
const MOSTLY_USED = 0.8;

/** What a project in hand has used of its budget, once that is 80% or more. Null before that. */
export function budgetUse(work: ProjectWork, currency: string): { used: number; says: string } | null {
  const standing = work.finished ? null : standingOf(work, currency);
  if (!standing) return null;
  const { limit, left, say, when } = standing;
  const used = (limit - left) / limit;
  if (used < MOSTLY_USED) return null;
  const of = left === 0 ? `all of its ${say(limit)}` : `${say(limit - left)} of its ${say(limit)}`;
  return { used, says: left < 0 ? `is ${say(-left)} over its ${say(limit)}${when}.` : `has used ${of}${when}.` };
}
