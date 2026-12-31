import { describe, expect, test } from "vitest";
import { projectSky, type WeekWork } from "./project-sky";

const work = (week: string, hours: number, rate = 120): WeekWork => ({
  week,
  minutes: hours * 60,
  rateCents: rate * 100,
});
const some = [work("2026-11-16", 4, 95), work("2026-11-09", 2, 95), work("2026-11-09", 14)];

describe("the picture of a project", () => {
  test("a block is as wide as its part of what was agreed, and as tall as its rate", () => {
    const sky = projectSky({ work: some, limitMinutes: 2400, stillMinutes: 600 });
    expect(sky?.blocks.map(({ from, left, width }) => [from, left, width])).toEqual([
      ["2026-11-09", 0, 35],
      ["2026-11-09", 35, 5],
      ["2026-11-16", 40, 10],
    ]);
    expect(sky?.blocks.map((block) => block.tall)).toEqual([1, 95 / 120, 95 / 120]);
    expect(sky).toMatchObject({ rest: { left: 50, width: 50, minutes: 1200 }, ahead: null, limit: null });
  });

  test("work still to do past the budget stands past its line", () => {
    const sky = projectSky({ work: some, limitMinutes: 1500, stillMinutes: 1800 });
    expect(sky).toMatchObject({
      rest: { left: 40, width: 10, minutes: 300 },
      ahead: { left: 50, width: 50, minutes: 1500 },
      limit: 50,
    });
  });

  test("time already over the budget has its line inside the blocks, and nothing left", () => {
    const sky = projectSky({ work: some, limitMinutes: 600, stillMinutes: 0 });
    expect(sky).toMatchObject({ rest: null, ahead: null, limit: 50 });
  });

  test("without a budget the picture is as wide as the work and what is still to do", () => {
    expect(projectSky({ work: some, limitMinutes: null, stillMinutes: 0 })).toMatchObject({ rest: null, limit: null });
    expect(projectSky({ work: some, limitMinutes: null, stillMinutes: 1200 })?.ahead).toMatchObject({ minutes: 1200 });
    expect(projectSky({ work: [], limitMinutes: null, stillMinutes: 0 })).toBeNull();
  });

  test("a long project is drawn by month", () => {
    const weeks = Array.from({ length: 40 }, (_, i) =>
      work(new Date(Date.UTC(2026, 0, 5 + i * 7)).toISOString().slice(0, 10), 1),
    );
    const sky = projectSky({ work: weeks, limitMinutes: null, stillMinutes: 0 });
    expect(sky?.by).toBe("month");
    expect(sky?.blocks[0]).toMatchObject({ from: "2026-01-01", minutes: 240 });
    expect(sky?.blocks.reduce((sum, block) => sum + block.minutes, 0)).toBe(2400);
  });

  test("the hours along the top stay clear of the words at the limit", () => {
    const sky = projectSky({ work: some, limitMinutes: 1020, stillMinutes: 1800 });
    expect(sky?.limit).toBe(34);
    expect(sky?.ticks.map((tick) => tick.minutes / 60)).toEqual([0, 32]);
  });
});
