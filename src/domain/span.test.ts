import { describe, expect, test } from "vitest";
import { saySpan, spanFrom, spanOnPaper, spanQuery } from "./span";

const TODAY = "2026-12-09";
const MONTH = { period: "this-month", from: "2026-12-01", to: "2026-12-31" };

describe("the time a report is about", () => {
  test("is a named period, or two days someone chose", () => {
    expect(spanFrom({ period: "last-month" }, TODAY)).toEqual({
      period: "last-month",
      from: "2026-11-01",
      to: "2026-11-30",
    });
    expect(spanFrom({ from: "2026-11-03", to: "2026-11-09" }, TODAY)).toEqual({
      period: "chosen",
      from: "2026-11-03",
      to: "2026-11-09",
    });
  });

  test.each([
    { from: "2026-11-09", to: "2026-11-03" },
    { from: "2026-02-30", to: "2026-03-01" },
    { from: "0001-01-01", to: "2026-03-01" },
    { from: "2000-01-01", to: "2026-03-01" },
    { from: "2026-11-09" },
    { period: "forever" },
  ])("%j makes no sense, so it is this month", (asked) => {
    expect(spanFrom(asked, TODAY)).toEqual(MONTH);
  });

  test("is said in words, and comes back from its own address", () => {
    const chosen = spanFrom({ from: "2025-12-30", to: "2026-01-02" }, TODAY);
    expect(saySpan(chosen)).toBe("from Dec 30, 2025 to Jan 2, 2026");
    expect(saySpan({ ...chosen, from: "2026-01-02" })).toBe("on Jan 2");
    expect(saySpan(spanFrom({}, TODAY))).toBe("this month");
    expect(spanOnPaper(spanFrom({}, TODAY))).toBe("Dec 1, 2026 to Dec 31, 2026");
    for (const span of [chosen, spanFrom({ period: "last-week" }, TODAY)]) {
      expect(spanFrom(Object.fromEntries(new URLSearchParams(spanQuery(span))), TODAY)).toEqual(span);
    }
  });
});
