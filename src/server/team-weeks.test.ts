import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { testDatabase } from "@test/database";
import { books } from "./reports/reports-fixture";
import { earlierWeeks } from "./team-weeks";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());

const MONDAY = "2026-12-07";

describe("earlier weeks", () => {
  test("say what is approved and what waits, week by week, the latest first", async () => {
    const b = await books(d);
    await b.hour({ workDate: "2026-12-07" }, b.sam);
    await b.hour({ workDate: "2026-12-06" }, b.sam);
    await b.approve(await b.hour({ workDate: "2026-11-30" }, b.sam));
    await b.approve(await b.hour({ workDate: "2026-11-29", minutes: 30 }, b.sam));
    await b.hour({ workDate: "2026-11-23" });

    const weeks = await b.run((tx) => earlierWeeks(tx, b.owner, MONDAY));
    const said = weeks.map((week) => [week.monday, week.name, week.minutes, week.waitingMinutes, week.standing]);
    expect(said).toEqual([
      ["2026-11-30", "Sam Whitlow", 120, 60, "Waiting for approval"],
      ["2026-11-23", "Jordan Pike", 60, 0, "Needs no approval"],
      ["2026-11-23", "Sam Whitlow", 30, 0, "Approved"],
    ]);
  });

  test("an old week is left out once it is approved, and stays while it waits", async () => {
    const b = await books(d);
    await b.approve(await b.hour({ workDate: "2026-06-01" }, b.sam));
    await b.hour({ workDate: "2026-05-04" }, b.sam);

    const weeks = await b.run((tx) => earlierWeeks(tx, b.owner, MONDAY));
    expect(weeks.map((week) => week.monday)).toEqual(["2026-05-04"]);
  });

  test("approved hours on an invoice can't be taken back", async () => {
    const b = await books(d);
    const entry = await b.hour({ workDate: "2026-12-01" }, b.sam);
    await b.approve(entry);
    const read = () => b.run((tx) => earlierWeeks(tx, b.owner, MONDAY));
    expect(await read()).toMatchObject([{ canReopen: true }]);
    await b.invoice({ cents: 10000, entries: [entry] });
    expect(await read()).toMatchObject([{ canReopen: false }]);
  });

  test("a member sees only their own, and can't reopen them", async () => {
    const b = await books(d);
    await b.hour({ workDate: "2026-12-01" });
    await b.approve(await b.hour({ workDate: "2026-12-01" }, b.sam));

    for (const who of [b.member, { ...b.owner, userId: b.sam }]) {
      const weeks = await b.asSam((tx) => earlierWeeks(tx, who, MONDAY));
      expect(weeks.map((week) => week.userId)).toEqual([b.sam]);
    }
    expect(await b.asSam((tx) => earlierWeeks(tx, b.member, MONDAY))).toMatchObject([{ canReopen: false }]);
  });
});
