import { describe, expect, it } from "vitest";
import { guessColumns, missingColumns, needsDayFirst, readRows, rowKeys, type GoodRow } from "./import-rows";

const HEADER = ["Date", "Client", "Project", "Description", "Hours", "Start", "End"];
const columns = guessColumns(HEADER);

type Cells = { date?: string; note?: string; length?: string; start?: string; end?: string };

const line = ({ date = "2026-12-09", note = "Logo", length = "1", start = "", end = "" }: Cells) => [
  date,
  "Harbor",
  "Website",
  note,
  length,
  start,
  end,
];

const read = (cells: Cells, dayFirst = false) => readRows([HEADER, line(cells)], columns, { dayFirst })[0];

describe("guessing what each column holds", () => {
  it("knows the usual headings", () => {
    expect(guessColumns(["Date", "Client", "Project", "Task", "Hours", "Start", "End"])).toEqual({
      date: 0,
      client: 1,
      project: 2,
      note: 3,
      length: 4,
      start: 5,
      end: 6,
    });
    expect(guessColumns([" description ", "DURATION"])).toEqual({ note: 0, length: 1 });
  });

  it("leaves unknown headings out", () => {
    expect(guessColumns(["Invoice no", "Date", "constructor", ""])).toEqual({ date: 1 });
  });

  it("takes the description over the task, and a length over its rounded twin", () => {
    expect(guessColumns(["Task", "Description", "Hours", "Hours Rounded"])).toEqual({ note: 1, length: 2 });
  });

  it.each([
    [
      "Toggl",
      "User,Email,Client,Project,Task,Description,Billable,Start date,Start time,End date,End time,Duration,Tags",
      { client: 2, project: 3, note: 5, billable: 6, date: 7, start: 8, end: 10, length: 11 },
    ],
    [
      "Harvest",
      "Date,Client,Project,Project Code,Task,Notes,Hours,Hours Rounded,Billable?,Invoiced?,Approved?",
      { date: 0, client: 1, project: 2, note: 5, length: 6, billable: 8, billed: 9 },
    ],
    [
      "Clockify",
      "Project,Client,Description,Task,User,Billable,Start Date,Start Time,End Date,End Time,Duration (h),Duration (decimal)",
      { project: 0, client: 1, note: 2, billable: 5, date: 6, start: 7, end: 9, length: 10 },
    ],
  ])("knows a file from %s", (_, header, columns) => {
    expect(guessColumns(header.split(","))).toEqual(columns);
  });

  it("says what is still to choose", () => {
    expect(missingColumns({})).toMatch(/the date/);
    expect(missingColumns({ date: 0 })).toMatch(/the client, or the project/);
    expect(missingColumns({ date: 0, project: 1, start: 2 })).toMatch(/the time it took/);
    expect(missingColumns({ date: 0, project: 1, start: 2, end: 3 })).toBeNull();
  });
});

describe("reading rows", () => {
  it("gives a row as a date, names, a note, minutes and a start", () => {
    expect(read({ length: "1.5", start: "9:15" })).toEqual({
      line: 2,
      date: "2026-12-09",
      client: "Harbor",
      project: "Website",
      note: "Logo",
      minutes: 90,
      start: 555,
      billable: true,
      billed: false,
      rateCents: null,
      currency: null,
    });
  });

  it.each(["2026-12-09", "12/09/2026", "09.12.2026", "Dec 9 2026", "December 9, 2026"])("reads the date %s", (date) => {
    expect(read({ date })).toMatchObject({ date: "2026-12-09" });
  });

  it("reads the day first when told to", () => {
    expect(read({ date: "12/09/2026" }, true)).toMatchObject({ date: "2026-09-12" });
  });

  it.each(["32/13/2026", "2026-02-30", "Foo 9 2026", "12/09/26", "tomorrow"])("says %s isn't a date", (date) => {
    expect(read({ date })).toEqual({ line: 2, problems: [`“${date}” isn't a date`] });
  });

  it("does not take a date from before 1970", () => {
    expect(read({ date: "1899-12-30" })).toEqual({ line: 2, problems: ["“1899-12-30” is before 1970"] });
  });

  it.each(["soon", "1:75", "h", "-1"])("says %s isn't a length", (length) => {
    expect(read({ length })).toEqual({ line: 2, problems: [`“${length}” isn't a length of time`] });
  });

  it("never turns a row without time into zero", () => {
    expect(read({ length: "0" })).toEqual({ line: 2, problems: ["“0” is no time at all"] });
    expect(read({ length: "25" })).toEqual({ line: 2, problems: ["“25” is longer than a day"] });
    expect(read({ length: "" })).toEqual({ line: 2, problems: ["There's no length, and no start and end"] });
  });

  it("works out the length from the start and the end", () => {
    expect(read({ length: "", start: "9:00 am", end: "1:30 PM" })).toMatchObject({ minutes: 270, start: 540 });
    expect(read({ length: "", start: "12am", end: "17:00:00" })).toMatchObject({ minutes: 1020, start: 0 });
  });

  it("keeps the length that was written when the start and end differ from it", () => {
    expect(read({ length: "7", start: "9:00", end: "17:00" })).toMatchObject({ minutes: 420, start: 540 });
  });

  it("does not guess that an end before the start is the next day", () => {
    expect(read({ length: "", start: "23:00", end: "1:00" })).toEqual({
      line: 2,
      problems: ["The end, “1:00”, isn't after the start, “23:00”"],
    });
  });

  it.each(["9", "25:00", "13pm", "noon"])("says %s isn't a time", (start) => {
    expect(read({ start })).toEqual({ line: 2, problems: [`“${start}” isn't a time`] });
  });

  it("says everything that is wrong with a row at once", () => {
    expect(read({ date: "", length: "soon", end: "later" })).toEqual({
      line: 2,
      problems: ["There's no date", "“soon” isn't a length of time", "“later” isn't a time"],
    });
  });

  it("does not cut a long note short", () => {
    expect(read({ note: "a".repeat(2001) })).toEqual({
      line: 2,
      problems: ["The note is longer than 2,000 characters"],
    });
  });

  it("numbers rows as the spreadsheet does and passes over empty ones", () => {
    const rows = readRows([HEADER, line({}), [""], ["", "", ""], line({ date: "x" })], columns, { dayFirst: false });
    expect(rows.map((row) => row.line)).toEqual([2, 5]);
  });

  it("uses the project's name for a row with no client, and General for one with no project", () => {
    const names = (client: string, project: string) =>
      readRows([HEADER, ["2026-12-09", client, project, "", "1"]], columns, { dayFirst: false })[0];
    expect(names("", "Website")).toMatchObject({ client: "Website", project: "Website" });
    expect(names("Harbor", "")).toMatchObject({ client: "Harbor", project: "General" });
    expect(names("", "")).toEqual({ line: 2, problems: ["There's no client and no project"] });
  });

  it("takes the file's word on what is billable and what was invoiced", () => {
    const header = ["Date", "Client", "Hours", "Billable?", "Invoiced?"];
    const cells = [header, ["2026-12-09", "Harbor", "1", "No", "No"], ["2026-12-09", "Harbor", "1", "Yes", "Yes"]];
    expect(readRows(cells, guessColumns(header), { dayFirst: false })).toMatchObject([
      { billable: false, billed: false },
      { billable: true, billed: true },
    ]);
  });
});

describe("what a row is known by", () => {
  const row = read({}) as GoodRow;

  it("is the same whatever line it is on and however its names are spelled", () => {
    expect(rowKeys([{ ...row, line: 9, client: "HARBOR" }])).toEqual(rowKeys([row]));
  });

  it("tells two rows alike apart", () => {
    const [first, second] = rowKeys([row, row]);
    expect(first).not.toBe(second);
  });
});

describe("whether the day comes first", () => {
  const ask = (...dates: string[]) => needsDayFirst([HEADER, ...dates.map((date) => line({ date }))], columns);

  it("is yes when a date only reads with the day first", () => {
    expect(ask("01/02/2026", "25/02/2026")).toBe("yes");
  });

  it("is no when a date only reads with the month first", () => {
    expect(ask("01/02/2026", "02/25/2026")).toBe("no");
  });

  it("is asked when every date reads both ways", () => {
    expect(ask("01/02/2026", "03/04/2026")).toBe("ask");
  });

  it("is asked when the file has dates of both kinds", () => {
    expect(ask("25/02/2026", "02/25/2026")).toBe("ask");
  });

  it("is still asked when other dates in the file are written out", () => {
    expect(ask("2026-12-09", "01/02/2026")).toBe("ask");
  });

  it("is not asked when no date depends on it", () => {
    expect(ask("2026-12-09", "Dec 9 2026", "32/13/2026", "")).toBe("no");
  });
});
