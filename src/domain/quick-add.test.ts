import { describe, expect, test } from "vitest";
import { parseQuickAdd } from "./quick-add";

const PROJECTS = [
  { id: "dispatch", name: "Dispatch board", clientId: "n", clientName: "Northline Freight" },
  { id: "booking", name: "Online booking", clientId: "h", clientName: "Harbor Dental" },
  { id: "site", name: "New website", clientId: "h", clientName: "Harbor Dental" },
];
const add = (text: string) => parseQuickAdd(text, PROJECTS);

test("the example in the box", () => {
  expect(add("45m call with Harbor at 2")).toEqual({
    ok: true,
    projectId: "booking",
    minutes: 45,
    start: 14 * 60,
    note: "Call with Harbor",
  });
});

test("a whole name is heard before the start of another one, whoever was worked for last", () => {
  const calloway = { id: "home", name: "Home page", clientId: "c", clientName: "Calloway Architects" };
  expect(parseQuickAdd("45m call with Harbor", [calloway, ...PROJECTS])).toMatchObject({ projectId: "booking" });
  expect(parseQuickAdd("1h north booking", PROJECTS)).toMatchObject({ projectId: "dispatch" });
});

describe("lengths", () => {
  test.each([
    ["1h harbor", 60],
    ["1h 30m harbor", 90],
    ["1h30 harbor", 90],
    ["1:30 harbor", 90],
    ["1.5 hours harbor", 90],
    ["90 min harbor", 90],
    ["2 hours and 15 minutes harbor", 135],
  ])("%s", (text, minutes) => expect(add(text)).toMatchObject({ ok: true, minutes, start: null, note: "" }));
});

describe("clock times", () => {
  test.each([
    ["1h harbor at 9", 540, 60],
    ["1h harbor at 12:15", 735, 60],
    ["1h harbor at 7pm", 1140, 60],
    ["harbor 9 to 10:30", 540, 90],
    ["harbor from 11 to 1", 660, 120],
    ["harbor 1-2:30pm", 780, 90],
  ])("%s", (text, start, minutes) => expect(add(text)).toMatchObject({ ok: true, start, minutes }));
});

test("a project's own words choose between one client's projects", () => {
  expect(add("30m harbor website copy")).toMatchObject({ projectId: "site", note: "Harbor website copy" });
  expect(add("30m dispatch")).toMatchObject({ projectId: "dispatch" });
});

test("what is missing is asked for in plain words", () => {
  expect(add("call with Harbor")).toMatchObject({ ok: false, error: expect.stringMatching(/How long/) as string });
  expect(add("45m lunch")).toMatchObject({ ok: false, error: expect.stringMatching(/such as Northline/) as string });
  expect(add("45m harbor at 25")).toMatchObject({ ok: false, error: expect.stringMatching(/isn't a time/) as string });
  expect(parseQuickAdd("45m call", [])).toEqual({ ok: false, error: "Add a client first." });
});
