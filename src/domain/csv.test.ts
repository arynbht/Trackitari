import { describe, expect, it } from "vitest";
import { parseCsv, plainAmount, writeCsv } from "./csv";

describe("reading a spreadsheet file", () => {
  it("splits lines into cells", () => {
    expect(parseCsv("Date,Hours\n2026-12-09,1.5\n")).toEqual([
      ["Date", "Hours"],
      ["2026-12-09", "1.5"],
    ]);
  });

  it("keeps commas and line breaks that are inside quotes", () => {
    expect(parseCsv('Note,Hours\n"Calls, then\nnotes",2')).toEqual([
      ["Note", "Hours"],
      ["Calls, then\nnotes", "2"],
    ]);
  });

  it("reads a doubled quote as one quote", () => {
    expect(parseCsv('"The ""new"" logo",""')).toEqual([['The "new" logo', ""]]);
  });

  it("keeps a quote in the middle of a cell", () => {
    expect(parseCsv('5" pipe,1')).toEqual([['5" pipe', "1"]]);
  });

  it("reads Windows and old Mac line ends", () => {
    expect(parseCsv("a,b\r\nc,d\r\n")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
    expect(parseCsv("a\rb")).toEqual([["a"], ["b"]]);
  });

  it("drops the byte order mark", () => {
    expect(parseCsv('\uFEFF"Date",Hours')).toEqual([["Date", "Hours"]]);
  });

  it("reads a file separated by semicolons", () => {
    expect(parseCsv('Date;"Note, long";Hours\n9;a,b;1')).toEqual([
      ["Date", "Note, long", "Hours"],
      ["9", "a,b", "1"],
    ]);
  });

  it("reads a file separated by tabs", () => {
    expect(parseCsv("Date\tHours\n9\t1,5")).toEqual([
      ["Date", "Hours"],
      ["9", "1,5"],
    ]);
  });

  it("keeps empty cells and empty lines, so row numbers match the spreadsheet", () => {
    expect(parseCsv("a,b,\n\n,d,")).toEqual([["a", "b", ""], [""], ["", "d", ""]]);
  });

  it("finds nothing in an empty file", () => {
    expect(parseCsv("")).toEqual([]);
  });

  it("says which row has a quote that is never closed, and reads no half file", () => {
    expect(() => parseCsv('a,b\n"open,1\nc,2')).toThrow("The quote that opens on line 2 isn't closed properly");
  });

  it("refuses a quoted cell with more text after its closing quote", () => {
    expect(() => parseCsv('"a,1\n"b",2')).toThrow("line 1");
  });
});

describe("writing a spreadsheet file", () => {
  it("can be read back as it was, with commas, quotes, line breaks and accents", () => {
    const rows = [
      ["Client", "Amount"],
      ['Zoë & Sons, "Ltd"', "12.50"],
      ["Two\nlines", ""],
    ];
    expect(parseCsv(writeCsv(rows))).toEqual(rows);
  });

  it.each(["=1+1", "+cmd", "+1", "-1", "-2+3", "-cmd", "@SUM(A1)", "\t=1", "\r=1", "\n=1"])(
    "puts a quote before %j, so nothing runs",
    (text) => {
      expect(parseCsv(writeCsv([[text]]))).toEqual([[`'${text}`]]);
    },
  );

  it("starts with the mark that makes Excel read accents", () => {
    expect(writeCsv([["Zoë"]])).toBe("\uFEFFZoë\r\n");
  });

  it("writes cents with two decimals", () => {
    expect([0, 5, 94_000, -120_005].map(plainAmount)).toEqual(["0.00", "0.05", "940.00", "-1200.05"]);
  });
});
