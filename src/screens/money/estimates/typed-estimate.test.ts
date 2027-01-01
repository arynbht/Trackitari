import { expect, test } from "vitest";
import type { EstimateSheet } from "@/data/estimate-sheet";
import { asInput, atRateOf, blankLine, fieldsOf, isClean, problemsIn, sumsOf, type Fields } from "./typed-estimate";

const hours = { ...blankLine(0, "hours", "110"), description: "Design", hours: "1h 30m" };
const fixed = { ...blankLine(1, "fixed"), description: "Photos", amount: "99.50" };
const fields: Fields = {
  clientId: "c",
  title: "Menu",
  validUntil: "2026-12-08",
  note: "",
  tax: "",
  lines: [hours, fixed],
};

test("what is typed adds up, and a part that can't be read counts as nothing", () => {
  const totalOf = (lines: Fields["lines"]) => sumsOf({ lines, tax: "" }).total;
  expect(totalOf([hours, fixed])).toEqual({ from: 16_500 + 9_950, to: 16_500 + 9_950 });
  expect(totalOf([{ ...hours, hours: "soon" }, fixed])).toEqual({ from: 9_950, to: 9_950 });
});

test("a range adds up at both ends, with the tax on each and without the optional lines", () => {
  const lines = [
    { ...hours, hours: "8 to 12" },
    { ...fixed, amount: "$200 - $300" },
    { ...fixed, optional: true },
  ];
  expect(sumsOf({ lines, tax: "10" })).toEqual({
    points: 1000,
    net: { from: 108_000, to: 162_000 },
    tax: { from: 10_800, to: 16_200 },
    total: { from: 118_800, to: 178_200 },
  });
});

test("a range written backwards, a tax that isn't one, and nothing but optional lines are said", () => {
  const backwards = { ...fields, tax: "lots", lines: [{ ...hours, hours: "12 to 8" }] };
  expect(problemsIn(backwards, null)).toMatchObject({
    tax: "Enter a percent from 0 to 100, such as 8.25.",
    lines: [{ hours: "Put the smaller one first." }],
  });
  const optional = { ...fields, validUntil: "", lines: [{ ...fixed, optional: true }] };
  expect(problemsIn(optional, null).none).toBeNull();
  expect(problemsIn(optional, "2026-12-09").none).toMatch(/isn’t optional/);
});

test("a day that has passed only matters once it gets its number", () => {
  expect(isClean(problemsIn(fields, null))).toBe(true);
  expect(problemsIn(fields, "2026-12-09").validUntil).toMatch(/has passed/);
});

test("everything wrong is said at once, each beside its field", () => {
  const problems = problemsIn({ ...fields, clientId: "", title: " ", lines: [blankLine(0, "hours")] }, null);
  expect(problems).toMatchObject({ client: "Choose a client.", title: "Give the estimate a title." });
  expect(Object.values(problems.lines[0]!).filter(Boolean)).toHaveLength(3);
  expect(problemsIn({ ...fields, lines: [] }, null).none).toBe("Add at least one line.");
});

test("a saved draft is typed back to the very same minutes and cents", () => {
  for (const minutes of [1, 20, 50, 95, 480, 1234]) {
    const kept = { description: "Design", optional: true, minutes, toMinutes: minutes + 7, rateCents: 10_050 };
    const sheet = { ...fields, taxBasisPoints: 825, lines: [{ id: "l", amountCents: 0, ...kept }] };
    const typed = asInput(null, fieldsOf(sheet as unknown as EstimateSheet, ""));
    expect(typed).toMatchObject({ taxBasisPoints: 825, lines: [kept] });
  }
});

test("choosing a client changes the rates nobody has typed over", () => {
  const typed = { ...hours, rate: "80" };
  expect(atRateOf([hours, typed, fixed], "110", "95").map((line) => line.rate)).toEqual(["95", "80", ""]);
});
