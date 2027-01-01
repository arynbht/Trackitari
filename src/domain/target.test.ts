import { expect, test } from "vitest";
import { targetWords, workingDays, type WeekTarget } from "./target";

// December 7, 2026 is a Monday, and the 9th the Wednesday.
const MONDAY = "2026-12-07";
const WEDNESDAY = "2026-12-09";
const HOURS: WeekTarget = { minutes: 30 * 60, cents: null, workDays: "12345", daysOff: [] };
const words = (target: Partial<WeekTarget>, minutes: number, cents = 0, today = WEDNESDAY) =>
  targetWords({ ...HOURS, ...target }, { monday: MONDAY, minutes, cents }, today, "USD");

test("a week says how far it is, and what is left for which days", () => {
  expect(words({}, 1110)).toBe("18:30 of your 30:00. That leaves 11:30 for today and 2 more days.");
  expect(words({}, 1110, 0, "2026-12-11")).toBe("18:30 of your 30:00. That leaves 11:30 for today.");
});

test("hours and money can both be wanted, or only money", () => {
  expect(words({ cents: 300_000 }, 1110, 185_050)).toBe(
    "18:30 of your 30:00 and $1,850.50 of your $3,000. That leaves 11:30 and $1,149.50 for today and 2 more days.",
  );
  expect(words({ cents: 300_000 }, 1800, 185_000)).toMatch(/That leaves \$1,150 for/);
  expect(words({ minutes: null, cents: 300_000 }, 600, 90_000)).toMatch(/^\$900 of your \$3,000\. /);
});

test("a day off takes its share of the week away", () => {
  expect(words({ daysOff: [WEDNESDAY] }, 1110)).toBe(
    "18:30 of your 24:00, with Wednesday off. That leaves 5:30 for 2 days.",
  );
  expect(words({ daysOff: ["2026-12-10", "2026-12-11"] }, 600)).toBe(
    "10:00 of your 18:00, with Thursday and Friday off. That leaves 8:00 for today.",
  );
  const all = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];
  expect(words({ daysOff: all }, 0)).toBe("You are off all week.");
});

test("a week of other days than Monday to Friday counts those", () => {
  expect(words({ workDays: "126" }, 600)).toBe("10:00 of your 30:00. That leaves 20:00 for 1 day.");
  expect(words({ workDays: "126", daysOff: ["2026-12-08"] }, 600)).toMatch(/^10:00 of your 20:00, with Tuesday off/);
  // A Wednesday they never work isn't a day off.
  expect(words({ workDays: "126", daysOff: [WEDNESDAY] }, 600)).toMatch(/^10:00 of your 30:00\. /);
  expect(words({ workDays: "" }, 600)).toBe("10:00 of your 30:00.");
  expect(workingDays(MONDAY, "71")).toEqual(["2026-12-07", "2026-12-13"]);
});

test("a week that got there says so, and one that is over or out of days says only how far it came", () => {
  expect(words({}, 1930)).toBe("32:10 of your 30:00. That is the whole week.");
  expect(words({}, 1110, 0, "2026-12-16")).toBe("18:30 of your 30:00.");
  expect(words({}, 1110, 0, "2026-12-12")).toBe("18:30 of your 30:00.");
});
