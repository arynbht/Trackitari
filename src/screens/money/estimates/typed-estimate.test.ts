import { expect, test } from "vitest";
import type { EstimateSheet } from "@/data/estimate-sheet";
import { asInput, atRateOf, blankLine, fieldsOf, isClean, problemsIn, totalOf, type Fields } from "./typed-estimate";

const hours = { ...blankLine(0, "hours", "110"), description: "Design", hours: "1h 30m" };
const fixed = { ...blankLine(1, "fixed"), description: "Photos", amount: "99.50" };
const fields: Fields = { clientId: "c", title: "Menu", validUntil: "2026-12-08", note: "", lines: [hours, fixed] };

test("what is typed adds up, and a part that can't be read counts as nothing", () => {
  expect(totalOf([hours, fixed])).toBe(16_500 + 9_950);
  expect(totalOf([{ ...hours, hours: "soon" }, fixed])).toBe(9_950);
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
    const line = { id: "l", description: "Design", minutes, rateCents: 10_050, amountCents: 0 };
    const sheet = { ...fields, lines: [line] } as unknown as EstimateSheet;
    expect(asInput(null, fieldsOf(sheet, "")).lines).toEqual([{ description: "Design", minutes, rateCents: 10_050 }]);
  }
});

test("choosing a client changes the rates nobody has typed over", () => {
  const typed = { ...hours, rate: "80" };
  expect(atRateOf([hours, typed, fixed], "110", "95").map((line) => line.rate)).toEqual(["95", "80", ""]);
});
