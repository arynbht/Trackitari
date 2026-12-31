import { expect, test } from "vitest";
import { choiceBetween, chosenOn, daysOfChoice, PICTURE_DAYS, pictureStart, pictureWeeks } from "./log-picture";

const TODAY = "2026-12-09";
const START = "2026-09-14";

test("the picture is the thirteen weeks up to this one", () => {
  expect(pictureStart(null, TODAY)).toBe(START);
  expect(pictureStart("2026-10-01", TODAY)).toBe(START);
  const weeks = pictureWeeks([], START);
  expect(weeks).toHaveLength(13);
  expect(weeks.at(-1)?.monday).toBe("2026-12-07");
});

test("days before the picture move it back, so what is chosen can be seen", () => {
  const start = pictureStart("2026-03-31", TODAY);
  expect(start).toBe("2026-01-05");
  expect(chosenOn({ from: "2026-03-01", to: "2026-03-31" }, start)).toEqual({ first: 55, last: 85 });
});

test("clients keep one order in every week, the most worked on first", () => {
  const share = (monday: string, clientId: string, minutes: number) => ({
    monday,
    clientId,
    clientName: clientId,
    color: "sun",
    minutes,
    cents: 0,
  });
  const weeks = pictureWeeks([share(START, "b", 10), share(START, "a", 5), share("2026-09-21", "a", 90)], START);
  expect(weeks[0]?.shares.map((s) => s.clientId)).toEqual(["a", "b"]);
});

test("days that run off the picture are cut at its edge, and days outside it aren't chosen", () => {
  expect(chosenOn({ from: null, to: null }, START)).toEqual({ first: 0, last: PICTURE_DAYS - 1 });
  expect(chosenOn({ from: "2026-11-30", to: null }, START)).toEqual({ first: 77, last: 90 });
  expect(chosenOn({ from: null, to: "2026-01-01" }, START)).toBeNull();
});

test("choosing up to today keeps up with the days to come", () => {
  expect(daysOfChoice({ first: 77, last: 90 }, START, TODAY)).toEqual({ from: "2026-11-30", to: null });
  expect(daysOfChoice({ first: 77, last: 80 }, START, TODAY)).toEqual({ from: "2026-11-30", to: "2026-12-03" });
});

test("dragging backwards works, and a narrow picture chooses whole weeks", () => {
  expect(choiceBetween(20, 10, false)).toEqual({ first: 10, last: 20 });
  expect(choiceBetween(20, 10, true)).toEqual({ first: 7, last: 20 });
});
