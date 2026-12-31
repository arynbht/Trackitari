import { expect, test } from "vitest";
import { clientSky, firstMonth, usualDays, type MonthWork } from "./client-sky";

const row = (month: string, state: MonthWork["state"], hours: number, rate: number): MonthWork => ({
  month,
  state,
  rateCents: rate * 100,
  minutes: hours * 60,
  cents: hours * rate * 100,
});

test("the picture is twelve months with this one last, whatever month it is", () => {
  expect(firstMonth("2026-12-09")).toBe("2026-01");
  expect(firstMonth("2027-01-31")).toBe("2026-02");
  const months = clientSky([], "2027-01-31").map(({ month }) => month);
  expect(months).toHaveLength(12);
  expect([months[0], months.at(-1)]).toEqual(["2026-02", "2027-01"]);
});

test("the busiest month fills its column, and the highest rate stands tallest", () => {
  const sky = clientSky(
    [row("2026-12", "open", 5, 90), row("2026-12", "open", 5, 120), row("2026-11", "paid", 5, 60)],
    "2026-12-09",
  );
  expect(sky.at(-1)).toMatchObject({ minutes: 600, cents: 105000, tall: 1 });
  expect(sky.at(-1)?.blocks.map(({ width, tall }) => [width, tall])).toEqual([
    [50, 1],
    [50, 0.75],
  ]);
  expect(sky.at(-2)?.blocks).toMatchObject([{ width: 50, tall: 0.5, state: "paid" }]);
  expect(sky[0]).toMatchObject({ minutes: 0, tall: 0, blocks: [] });
});

test("time nobody is charged for stays low, and a member's blocks give no rate away", () => {
  const rows = [row("2026-12", "free", 1, 0), row("2026-12", "paid", 1, 100)];
  expect(
    clientSky(rows, "2026-12-09")
      .at(-1)
      ?.blocks.map((block) => block.tall),
  ).toEqual([1, 0.25]);
  expect(
    new Set(
      clientSky(rows, "2026-12-09", true)
        .at(-1)
        ?.blocks.map((block) => block.tall),
    ).size,
  ).toBe(1);
});

test("how long they usually take isn't changed by one bill they forgot", () => {
  expect(usualDays([8, 9, 90])).toBe(9);
  expect(usualDays([8, 9])).toBe(9);
  expect(usualDays([])).toBeNull();
});
