import { expect, test } from "vitest";
import { dayTotals, namedHours, overlapWith, picturesOf, pictureOf, type Block } from "./day";

const block = (over: Partial<Block>): Block => ({
  id: "a",
  kind: "done",
  projectId: "p",
  projectName: "Project",
  clientName: "Client",
  color: "sun",
  start: 540,
  minutes: 60,
  chargeMinutes: over.minutes ?? 60,
  rateCents: 10000,
  note: "",
  source: "",
  billable: true,
  billed: false,
  ...over,
});

test("a suggestion or a plan is never counted as earned", () => {
  const day = [
    block({}),
    block({ kind: "running", minutes: 30 }),
    block({ kind: "missing", minutes: 41, rateCents: 12000 }),
    block({ kind: "planned" }),
    block({ rateCents: 0 }),
  ];
  expect(dayTotals(day)).toEqual({ minutes: 150, cents: 15000, missingCents: 8200, missingMinutes: 41 });
});

test("the day keeps its width, and grows for early and late work", () => {
  expect(pictureOf([block({})])).toMatchObject({ from: 495, to: 1050, looseFrom: null });
  expect(pictureOf([block({ start: 300 }), block({ start: 1200 })])).toMatchObject({ from: 285, to: 1275 });
  expect(pictureOf([]).hours).toEqual([540, 600, 660, 720, 780, 840, 900, 960, 1020]);
});

test("the time it is now is always on the picture, however late or early", () => {
  for (const now of [10, 700, 1156, 1430]) {
    const { from, to } = pictureOf([], now);
    expect(from).toBeLessThan(now);
    expect(to).toBeGreaterThan(now);
  }
  expect(pictureOf([], 700)).toEqual(pictureOf([]));
});

test("time with no clock time stands after the day and never on top of it", () => {
  const picture = pictureOf([block({ id: "x", start: null }), block({ id: "y", start: null, minutes: 30 }), block({})]);
  expect(picture.looseFrom).toBe(1050);
  expect(picture.blocks.map((b) => [b.id, b.from, b.to])).toEqual([
    ["a", 540, 600],
    ["x", 1050, 1110],
    ["y", 1115, 1145],
  ]);
});

test("an hour is named only where its name has room", () => {
  const plain = pictureOf([]);
  expect(namedHours(plain, null)).toEqual(plain.hours);
  // At 3:05 pm the line and its clock stand where "3 pm" would, and at 2:40 pm too.
  expect(namedHours(plain, 905)).not.toContain(900);
  expect(namedHours(plain, 880)).not.toContain(900);
  expect(namedHours(plain, 930)).toContain(900);
  const loose = pictureOf([block({ start: null, minutes: 240 })]);
  expect(loose.hours).toContain(1020);
  expect(namedHours(loose, null)).not.toContain(1020);
  const endless = pictureOf([block({ start: 15, minutes: 1400 })]);
  expect(namedHours(endless, null)).toEqual([120, 240, 360, 480, 600, 720, 840, 960, 1080, 1200, 1320]);
});

test("a week's small pictures share one scale, and time with no clock time stands after the day", () => {
  const { from, to, days } = picturesOf([[block({})], [block({ start: null, minutes: 300 }), block({})], []]);
  expect({ from, to }).toEqual({ from: 495, to: 1370 });
  expect(days.map((day) => day.map((one) => [one.from, one.to]))).toEqual([
    [[540, 600]],
    [
      [540, 600],
      [1050, 1350],
    ],
    [],
  ]);
});

test("touching is not overlapping", () => {
  const day = [block({})];
  expect(overlapWith(day, 600, 30)).toBeNull();
  expect(overlapWith(day, 480, 60)).toBeNull();
  expect(overlapWith(day, 599, 30)?.id).toBe("a");
  expect(overlapWith(day, 550, 10, "a")).toBeNull();
  expect(overlapWith([block({ kind: "missing" })], 550, 10)).toBeNull();
});
