import { describe, expect, test } from "vitest";
import { daysName, logHeadline, readView, writeView } from "./log-view";

const TODAY = "2026-12-09";
const ID = "00000000-0000-4000-8000-0000000000aa";
const read = (params: object, canManage = true) => readView(params, TODAY, canManage);

describe("what an address asks for", () => {
  test("nothing asked is last week and this week", () => {
    expect(read({})).toMatchObject({ span: "recent", from: "2026-11-30", to: null, client: null, find: "" });
  });

  test("a client or some words are looked for on every day", () => {
    expect(read({ client: ID })).toMatchObject({ client: ID, span: "all", from: null, to: null });
    expect(read({ find: "lunch menus" })).toMatchObject({ find: "lunch menus", span: "all" });
    expect(read({ find: "lunch", from: "2026-12-01" })).toMatchObject({ span: null, from: "2026-12-01", to: null });
  });

  test("values that make no sense are left out", () => {
    const bad = {
      client: "x",
      project: ["a", "b"],
      show: "money",
      days: "someday",
      from: "2026-02-31",
      to: "0000-01-01",
    };
    expect(read(bad)).toEqual(read({}));
    expect(read({ find: "a\u0000b" }).find).toBe("a b");
    expect(read({ find: "x".repeat(500) }).find).toHaveLength(80);
  });

  test("days given backwards are turned around", () => {
    expect(read({ from: "2026-12-05", to: "2026-12-01" })).toMatchObject({ from: "2026-12-01", to: "2026-12-05" });
  });

  test("a member can't ask about other people or about bills", () => {
    expect(read({ person: ID, show: "unbilled" }, false)).toMatchObject({ person: null, show: null });
    expect(read({ show: "waiting" }, false).show).toBe("waiting");
  });
});

test.each([
  {},
  { days: "all" },
  { days: "last-month", client: ID },
  { client: ID },
  { client: ID, days: "recent" },
  { from: "2026-11-01", to: "2026-11-30", show: "unbilled" },
  { find: "50% off & more", task: ID, person: ID },
])("the address of %j reads back the same", (params) => {
  const view = read(params);
  expect(read(Object.fromEntries(new URLSearchParams(writeView(view))))).toEqual(view);
});

test("the longest view fits in what the database keeps", () => {
  const view = read({ client: ID, project: ID, task: ID, person: ID, show: "unbillable", find: "日".repeat(200) });
  expect(writeView(view).length).toBeLessThanOrEqual(1000);
});

test("a view named after a period moves on with the days", () => {
  const query = Object.fromEntries(new URLSearchParams(writeView(read({ days: "last-month" }))));
  expect(readView(query, "2027-03-02", true)).toMatchObject({ from: "2027-02-01", to: "2027-02-28" });
});

test("the headline says how much and when", () => {
  expect(logHeadline(3390, read({}), TODAY)).toBe("56:30 since November 30.");
  expect(logHeadline(60, read({ from: "2026-12-01", to: "2026-12-04" }), TODAY)).toBe(
    "1:00 from December 1 to December 4.",
  );
  expect(logHeadline(60, read({ from: "2026-12-04", to: "2026-12-04" }), TODAY)).toBe("1:00 on December 4.");
  expect(logHeadline(60, read({ to: "2025-12-04" }), TODAY)).toBe("1:00 up to Dec 4, 2025.");
  expect(logHeadline(90, read({ client: ID }), TODAY)).toBe("1:30 in all.");
  expect(logHeadline(0, read({ find: "x" }), TODAY)).toBe("Nothing matches.");
});

test("the days have a short name", () => {
  expect(daysName({ from: "2026-11-30", to: "2026-12-09" }, TODAY)).toBe("Nov 30 to Dec 9");
  expect(daysName({ from: "2025-11-30", to: null }, TODAY)).toBe("Since Nov 30, 2025");
  expect(daysName({ from: null, to: null }, TODAY)).toBe("Every day");
});
