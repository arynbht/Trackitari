import { describe, expect, test } from "vitest";
import { budgetUse, budgetWarning, projectHeadline, stillToDo, type ProjectWork, type TaskWork } from "./budget";

const task = (hours: number | null, spent: number, over: Partial<TaskWork> = {}): TaskWork => ({
  estimateMinutes: hours === null ? null : hours * 60,
  minutes: spent * 60,
  done: false,
  rateCents: 12000,
  ...over,
});

/** Online booking as it stands in the sample: 37:15 of 40:00 used, and 4:15 of work still to do. */
const booking: ProjectWork = {
  name: "Online booking",
  finished: false,
  budget: { kind: "hours", minutes: 2400, every: "once" },
  minutes: 2235,
  cents: 440000,
  expenseCents: 0,
  allMinutes: 2235,
  rateCents: 12000,
  tasks: [task(16, 13.75), task(4, 9, { done: true }), task(2, 0)],
};
const say = (over: Partial<ProjectWork> = {}) => projectHeadline({ ...booking, ...over }, "USD");
const words = (over: Partial<ProjectWork> = {}) => {
  const { title, attention } = say(over);
  return [title, attention].filter(Boolean).join(" ");
};

describe("a budget in hours", () => {
  test("unfinished tasks that need more than is left are a warning, with how far over", () => {
    expect(say()).toEqual({
      title: "Online booking has 2:45 left,",
      attention: "and is heading 1:30 over.",
      because: "The unfinished tasks still need 4:15, by their own estimates.",
    });
  });

  test("tasks that fit in what is left are no warning, down to the minute", () => {
    expect(words({ tasks: [task(2.75, 0)] })).toBe("Online booking has 2:45 left.");
    expect(words({ tasks: [task(3, 0)] })).toBe("Online booking has 2:45 left, and is heading 0:15 over.");
  });

  test("a finished task needs nothing more, however little time it took", () => {
    expect(words({ tasks: [task(20, 1, { done: true })] })).toBe("Online booking has 2:45 left.");
  });

  test("tasks nobody guessed, and tasks past their guess, are said to be unknown", () => {
    expect(say({ tasks: [task(null, 3), task(null, 0), task(3, 4.75)] })).toEqual({
      title: "Online booking has 2:45 left.",
      because:
        "2 unfinished tasks have no estimate, and 1 unfinished task is past its estimate, so it could need more.",
    });
  });

  test("with no tasks at all it says only what is left", () => {
    expect(say({ tasks: [] })).toEqual({ title: "Online booking has 2:45 left.", because: undefined });
  });

  test("used up, and already over", () => {
    expect(words({ minutes: 2400, tasks: [] })).toBe("Online booking has used all of its 40:00.");
    expect(words({ minutes: 2400, tasks: [task(1, 0)] })).toBe(
      "Online booking has used all of its 40:00, and is heading 1:00 over.",
    );
    expect(words({ minutes: 2580, tasks: [] })).toBe("Online booking has used 43:00, 3:00 over its 40:00.");
    expect(words({ minutes: 2580 })).toBe("Online booking is 3:00 over its 40:00, and is heading 7:15 over.");
  });

  test("a monthly one counts this month, and says so", () => {
    const monthly: Partial<ProjectWork> = {
      name: "Care plan",
      budget: { kind: "hours", minutes: 240, every: "month" },
      minutes: 180,
      allMinutes: 3000,
    };
    expect(words({ ...monthly, tasks: [] })).toBe("Care plan has 1:00 left this month.");
    expect(words({ ...monthly, tasks: [task(2, 0)] })).toBe(
      "Care plan has 1:00 left this month, and is heading 1:00 over.",
    );
    expect(say({ ...monthly, tasks: [task(2, 0)] }).because).toBe(
      "The unfinished tasks still need 2:00, by their own estimates, if all of it is done this month.",
    );
    expect(words({ ...monthly, minutes: 300, tasks: [] })).toBe(
      "Care plan has used 5:00 this month, 1:00 over its 4:00.",
    );
  });
});

test("a budget in dollars counts the tasks at the rate of whoever is on them", () => {
  const money: Partial<ProjectWork> = { budget: { kind: "money", cents: 500000, every: "once" }, cents: 470000 };
  expect(words({ ...money, tasks: [task(1, 0), task(2, 0, { rateCents: 9500 })] })).toBe(
    "Online booking has $300 left, and is heading $10 over.",
  );
  expect(words({ ...money, tasks: [task(1, 0)] })).toBe("Online booking has $300 left.");
  expect(words({ ...money, cents: 512500, tasks: [] })).toBe("Online booking has used $5,125, $125 over its $5,000.");
  expect(say({ ...money, tasks: [task(9, 0, { rateCents: 0 })] }).because).toBe(
    "The unfinished tasks still need 9:00, by their own estimates. They have no rate, so what that costs isn't known.",
  );
});

describe("a fixed price", () => {
  const price: Partial<ProjectWork> = { name: "Reminder texts", budget: { kind: "price", cents: 180000 } };

  test("is measured against the hours put in and still to come", () => {
    expect(words({ ...price, minutes: 600, tasks: [] })).toBe("Reminder texts is $1,800 for 10:00 so far.");
    expect(words({ ...price, minutes: 600, tasks: [task(10, 0)] })).toBe(
      "Reminder texts is $1,800 for 10:00 so far, and is heading for $90 an hour.",
    );
    expect(words({ ...price, minutes: 1800, tasks: [] })).toBe(
      "Reminder texts is $1,800 for 30:00 so far, which is $60 an hour.",
    );
    expect(say({ ...price, minutes: 600, tasks: [] }).because).toBe("At $120 an hour, the price covers 15:00.");
  });

  test("with nothing logged, and with no usual rate to compare it to", () => {
    expect(words({ ...price, minutes: 0, tasks: [] })).toBe("Reminder texts is $1,800 with no time on it yet.");
    expect(say({ ...price, minutes: 6000, rateCents: 0, tasks: [] })).toEqual({
      title: "Reminder texts is $1,800 for 100:00 so far.",
      because: undefined,
    });
  });
});

test("with no budget it says what was logged and what is still to do", () => {
  const none: Partial<ProjectWork> = { budget: { kind: "none" } };
  expect(words({ ...none })).toBe("Online booking has 37:15 logged.");
  expect(say(none).because).toMatch(/still need 4:15/);
  expect(words({ ...none, minutes: 0 })).toBe("Online booking has no time on it yet.");
});

test("a finished project is no longer heading anywhere", () => {
  const finished = { finished: true };
  expect(words(finished)).toBe("Online booking took 37:15, inside its 40:00.");
  expect(words({ ...finished, minutes: 2580, allMinutes: 2580 })).toBe(
    "Online booking took 43:00, 3:00 over its 40:00.",
  );
  expect(say({ ...finished, budget: { kind: "price", cents: 180000 }, allMinutes: 1200 })).toEqual({
    title: "Online booking took 20:00 for $1,800.",
    because: "That is $90 an hour.",
  });
  expect(words({ ...finished, budget: { kind: "hours", minutes: 240, every: "month" } })).toBe(
    "Online booking took 37:15.",
  );
});

test("a finished project nobody worked on says so", () => {
  expect(words({ finished: true, minutes: 0, allMinutes: 0 })).toBe("Online booking has no time on it.");
});

test("a client's page hears only about projects that need looking at", () => {
  const warn = (over: Partial<ProjectWork>) => budgetWarning({ ...booking, ...over }, "USD");
  expect(warn({})).toBe("Online booking is heading 1:30 over.");
  expect(warn({ minutes: 2580, tasks: [] })).toBe("Online booking is 3:00 over its 40:00.");
  expect(warn({ minutes: 2580 })).toBe("Online booking is heading 7:15 over.");
  expect(warn({ tasks: [] })).toBeNull();
  expect(warn({ finished: true })).toBeNull();
  expect(warn({ budget: { kind: "none" } })).toBeNull();
});

test("time past an estimate doesn't pay for another task", () => {
  expect(stillToDo([task(3, 5), task(2, 0.5)])).toEqual({ minutes: 90, cents: 18000, unguessed: 0, past: 1 });
});

test("a budget is spoken of from 80% on, and differently once it is gone", () => {
  const use = (over: Partial<ProjectWork>) => budgetUse({ ...booking, ...over }, "USD")?.says ?? null;
  expect(use({ minutes: 1919 })).toBeNull();
  expect(use({ minutes: 1920 })).toBe("has used 32:00 of its 40:00.");
  expect(use({ minutes: 2400 })).toBe("has used all of its 40:00.");
  expect(use({ minutes: 2580 })).toBe("is 3:00 over its 40:00.");
  expect(use({ budget: { kind: "money", cents: 500_000, every: "month" } })).toBe(
    "has used $4,400 of its $5,000 this month.",
  );
  expect(use({ finished: true })).toBeNull();
  expect(use({ budget: { kind: "price", cents: 1 } })).toBeNull();
});

test("a budget in money says how much of it went on expenses, and one in hours has none to speak of", () => {
  const spent = { cents: 300_000, expenseCents: 19_800, tasks: [] };
  const of = "$198 of what is used is for expenses the client pays back.";
  expect(say({ ...spent, budget: { kind: "money", cents: 500_000, every: "once" } })).toEqual({
    title: "Online booking has $2,000 left.",
    because: of,
  });
  expect(say(spent).because).toBeUndefined();
});
