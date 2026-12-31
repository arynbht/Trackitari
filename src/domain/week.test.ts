import { expect, test } from "vitest";
import type { Block, DayBlocks } from "./day";
import { weekFrom, weekGrid, weekHeadline } from "./week";

const block = (over: Partial<Block>): Block => ({
  id: "a",
  kind: "done",
  projectId: "booking",
  projectName: "Online booking",
  clientName: "Harbor Dental",
  color: "sun",
  start: 540,
  minutes: 60,
  chargeMinutes: over.minutes ?? 60,
  rateCents: 12000,
  note: "",
  source: "",
  billable: true,
  billed: false,
  ...over,
});

const dispatch = { projectId: "dispatch", projectName: "Dispatch board", clientName: "Northline Freight" };
const intake = { projectId: "intake", projectName: "Intake form" };

const day = (date: string, ...blocks: Block[]): DayBlocks => ({ date, blocks, commits: [] });

test("each project has one row with its minutes per day, its total and what it is worth", () => {
  const week = weekGrid([
    day("2026-12-07", block({ id: "1", minutes: 90 }), block({ id: "2", minutes: 30 })),
    day("2026-12-08", block({ id: "3", kind: "running", minutes: 45 })),
  ]);
  expect(week.rows).toHaveLength(1);
  expect(week.rows[0]).toMatchObject({ clientName: "Harbor Dental", minutes: 165, cents: 33000 });
  expect(week.rows[0]?.cells.map((cell) => cell.minutes)).toEqual([120, 45]);
  expect(week.rows[0]?.cells[0]?.blocks.map((b) => b.id)).toEqual(["1", "2"]);
});

test("rows are in order of client, then project", () => {
  const week = weekGrid([day("2026-12-07", block(dispatch), block({}), block(intake))]);
  expect(week.rows.map((row) => row.projectName)).toEqual(["Intake form", "Online booking", "Dispatch board"]);
});

test("the week adds up each day and everything together", () => {
  const week = weekGrid([
    day("2026-12-07", block({}), block({ ...dispatch, minutes: 30, rateCents: 9500 })),
    day("2026-12-08", block({ minutes: 15 })),
    day("2026-12-09"),
  ]);
  expect(week.days).toEqual([
    { date: "2026-12-07", minutes: 90 },
    { date: "2026-12-08", minutes: 15 },
    { date: "2026-12-09", minutes: 0 },
  ]);
  expect(week).toMatchObject({ minutes: 105, cents: 19750 });
});

test("a suggestion or a plan is never counted and makes no row", () => {
  const week = weekGrid([day("2026-12-07", block({ kind: "missing" }), block({ ...dispatch, kind: "planned" }))]);
  expect(week).toMatchObject({ rows: [], minutes: 0, cents: 0 });
});

test("the week asked for is shown, from its Monday", () => {
  expect(weekFrom("2026-11-30", "2026-12-09")).toBe("2026-11-30");
  expect(weekFrom("2026-12-03", "2026-12-09")).toBe("2026-11-30");
});

test("a bad or future week falls back to this week", () => {
  const bad = [undefined, "", "soon", "2026-13-01", "2026-02-30", "0001-01-01", ["2026-11-30"], "2026-12-14"];
  for (const param of bad) expect(weekFrom(param, "2026-12-09")).toBe("2026-12-07");
});

test("the headline says how long the week was and what it is worth", () => {
  const week = { minutes: 1141, cents: 204308 };
  expect(weekHeadline(week, "2026-12-07", "2026-12-09", "USD")).toBe("19:01 this week, worth $2,043.08.");
  expect(weekHeadline(week, "2026-11-30", "2026-12-09", "USD")).toBe("19:01 the week of Nov 30, worth $2,043.08.");
});

test("the headline names no amount when nothing is billable, and says so when nothing is logged", () => {
  expect(weekHeadline({ minutes: 60, cents: 0 }, "2026-12-07", "2026-12-09", "USD")).toBe("1:00 this week.");
  expect(weekHeadline({ minutes: 0, cents: 0 }, "2026-12-07", "2026-12-09", "USD")).toBe("Nothing logged this week.");
  expect(weekHeadline({ minutes: 0, cents: 0 }, "2026-11-30", "2026-12-09", "USD")).toBe(
    "Nothing logged the week of Nov 30.",
  );
});
