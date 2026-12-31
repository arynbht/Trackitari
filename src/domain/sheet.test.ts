import { describe, expect, test } from "vitest";
import { sayCell, sheetCsv, sumOf, type Sheet } from "./sheet";

const sheet: Sheet = {
  title: "Work",
  about: [],
  days: ["2026-12-09"],
  currency: "EUR",
  groups: ["Project"],
  columns: [
    { name: "Day", kind: "date" },
    { name: "Note", kind: "text" },
    { name: "Hours", kind: "hours" },
    { name: "Amount", kind: "money" },
    { name: "Share", kind: "share" },
  ],
  sections: [
    {
      group: ["=Booking"],
      rows: [{ key: "a", cells: ["2026-12-09", 'Calls, "notes"', 90, -1250, 50] }],
      total: ["", null, 90, -1250, null],
    },
  ],
  total: ["Total", null, 90, -1250, null],
};

describe("a sheet as a CSV", () => {
  test("has plain numbers with their unit in the heading, and no totals to add in twice", () => {
    expect(sheetCsv(sheet)).toBe(
      "\uFEFFProject,Day,Note,Hours,Amount (EUR),Share (%)\r\n" +
        '\'=Booking,2026-12-09,"Calls, ""notes""",1:30,-12.50,50\r\n',
    );
  });

  test("leaves a figure nobody gave empty, and not zero", () => {
    const rows = [{ key: "a", cells: ["2026-12-09", "", null, null, null] }];
    expect(sheetCsv({ ...sheet, sections: [{ group: [""], rows }] })).toContain("\r\n,2026-12-09,,,,\r\n");
  });
});

test("a cell reads the way the rest of the app says it", () => {
  expect(sayCell("2026-12-09", "date", "USD")).toBe("Dec 9");
  expect(sayCell("Total", "date", "USD")).toBe("Total");
  expect(sayCell(90, "hours", "USD")).toBe("1:30");
  expect(sayCell(-1250, "money", "USD")).toBe("-$12.50");
  expect(sayCell(50, "share", "USD")).toBe("50%");
  expect(sayCell(null, "money", "USD")).toBe("");
});

test("a column nobody has a figure in adds up to nothing, not to zero", () => {
  const row = (...cells: (number | null)[]) => ({ key: "a", cells });
  expect(sumOf([row(null, 5), row(null, 6)], 0)).toBeNull();
  expect(sumOf([row(null, 5), row(null, 6)], 1)).toBe(11);
});
