import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { testDatabase } from "@test/database";
import { dailyReports } from "@/db/schema";
import { Refusal } from "./action";
import {
  dailySheet,
  dayInWords,
  dayOfReports,
  openBlockers,
  reportForm,
  saveReport,
  sortBlocker,
  type ReportInput,
} from "./daily-reports";
import { books, DECEMBER, TODAY } from "./reports/reports-fixture";

let d: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  d = await testDatabase();
});
afterAll(() => d.close());
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-09T13:47:00Z"), toFake: ["Date"] });
});
afterEach(() => vi.useRealTimers());

const said = (words: Partial<ReportInput> = {}): ReportInput => ({
  day: TODAY,
  did: "Built the calendar",
  next: "",
  blocked: "",
  ...words,
});

async function setUp() {
  const b = await books(d);
  const samWrites = (words?: Partial<ReportInput>) => b.asSam((tx) => saveReport(tx, b.member, said(words)));
  const jordanWrites = (words?: Partial<ReportInput>) => b.run((tx) => saveReport(tx, b.owner, said(words)));
  const jordanReads = (day = TODAY) => b.run((tx) => dayOfReports(tx, b.owner, day));
  const samReads = (day = TODAY) => b.asSam((tx) => dayOfReports(tx, b.member, day));
  const stuck = () => b.run((tx) => openBlockers(tx, b.owner));
  return { ...b, samWrites, jordanWrites, jordanReads, samReads, stuck };
}

describe("writing a report", () => {
  test("there is one for each day, and saving again changes it", async () => {
    const t = await setUp();
    await t.samWrites();
    await t.samWrites({ did: "Built the calendar and the emails" });

    expect(await t.samReads()).toMatchObject({ mine: { did: "Built the calendar and the emails" }, others: [] });
    expect((await t.jordanReads()).others).toHaveLength(1);
  });

  test("a day that hasn't come yet is refused", async () => {
    const t = await setUp();
    await expect(t.samWrites({ day: "2026-12-10" })).rejects.toThrow(Refusal);
  });

  test("an empty one is refused", () => {
    expect(reportForm.safeParse(said({ did: "  " })).success).toBe(false);
    expect(reportForm.safeParse(said({ did: "", blocked: "Waiting" })).success).toBe(true);
  });
});

describe("who reads what", () => {
  test("a member sees only their own, on the day, before it and in the file", async () => {
    const t = await setUp();
    await t.jordanWrites({ did: "Private to managers", blocked: "Money" });
    await t.jordanWrites({ day: "2026-12-08", did: "Private to managers" });
    await t.samWrites();

    const forged = { ...t.owner, userId: t.sam };
    for (const who of [t.member, forged]) {
      const read = await t.asSam(async (tx) => [
        await dayOfReports(tx, who, TODAY),
        await openBlockers(tx, who),
        await dailySheet(tx, who, DECEMBER),
      ]);
      expect(JSON.stringify(read)).toContain("Built the calendar");
      expect(JSON.stringify(read)).not.toContain("Private to managers");
    }
    expect((await t.samReads()).missing).toEqual([]);
  });

  test("a manager sees everyone's, whoever is stuck first, and who hasn't written", async () => {
    const t = await setUp();
    const others = [await d.join(t.ws.id, "member"), await d.join(t.ws.id, "manager")] as const;
    const as = (userId: string) => ({ ...t.member, userId });
    await t.samWrites();
    await d.as(others[0], (tx) => saveReport(tx, as(others[0]), said({ blocked: "No password" })));

    const { others: read, missing } = await t.jordanReads();
    expect(read.map((report) => report.userId)).toEqual([others[0], t.sam]);
    expect(missing).toHaveLength(1);
  });

  test("the two weeks before are listed, and nothing older", async () => {
    const t = await setUp();
    for (const day of ["2026-12-08", "2026-11-25", "2026-11-24"]) await t.samWrites({ day });
    expect((await t.jordanReads()).earlier.map((report) => report.day)).toEqual(["2026-12-08", "2026-11-25"]);
  });

  test("another workspace's stay out", async () => {
    const [mine, theirs] = [await setUp(), await setUp()];
    await theirs.samWrites({ blocked: "No password" });
    expect(await mine.stuck()).toEqual([]);
    expect((await mine.jordanReads()).others).toEqual([]);
  });
});

describe("a blocker", () => {
  test("stays open from any day until it is sorted, the oldest first, and can be opened again", async () => {
    const t = await setUp();
    await t.samWrites({ day: "2026-12-08", blocked: "No logo" });
    await t.samWrites({ day: "2026-10-01", blocked: "No password" });
    expect((await t.stuck()).map((report) => report.blocked)).toEqual(["No password", "No logo"]);

    const sort = (sorted: boolean) =>
      t.run((tx) => sortBlocker(tx, t.owner, { userId: t.sam, day: "2026-12-08", sorted }));
    await sort(true);
    expect((await t.stuck()).map((report) => report.blocked)).toEqual(["No password"]);
    await sort(false);
    expect(await t.stuck()).toHaveLength(2);
  });

  test("stays sorted when the rest is edited, and opens again when it says something new", async () => {
    const t = await setUp();
    await t.samWrites({ blocked: "No logo" });
    await t.run((tx) => sortBlocker(tx, t.owner, { userId: t.sam, day: TODAY, sorted: true }));
    await t.samWrites({ blocked: "No logo", next: "Emails" });
    expect(await t.stuck()).toEqual([]);
    await t.samWrites({ blocked: "The logo is too small" });
    expect(await t.stuck()).toHaveLength(1);
  });

  test("a member can sort their own and nobody else's", async () => {
    const t = await setUp();
    await t.jordanWrites({ blocked: "Money" });
    await t.samWrites({ blocked: "No logo" });
    const sort = (userId: string, who = t.member) =>
      t.asSam((tx) => sortBlocker(tx, who, { userId, day: TODAY, sorted: true }));
    await sort(t.sam);
    await expect(sort(t.ws.owner)).rejects.toThrow(Refusal);
    await expect(sort(t.ws.owner, { ...t.owner, userId: t.sam })).rejects.toThrow(Refusal);
    expect((await t.stuck()).map((report) => report.blocked)).toEqual(["Money"]);
  });

  test("a manager can't change someone's words", async () => {
    const t = await setUp();
    await t.samWrites();
    await expect(t.run((tx) => tx.update(dailyReports).set({ did: "Nothing" }))).rejects.toThrow();
  });
});

test("the day's logged time is offered in words, only the person's own, and saves nothing", async () => {
  const t = await setUp();
  await t.hour({ note: "Built the calendar" }, t.sam);
  await t.hour({ note: "Fixed the emails", minutes: 30 }, t.sam);
  await t.hour({ note: "Not theirs" });
  await t.hour({ note: "Another day", workDate: "2026-12-08" }, t.sam);

  const words = await t.asSam((tx) => dayInWords(tx, t.member, TODAY));
  expect(words).toBe("Test workspace client, Project, 1:30: Built the calendar. Fixed the emails.");
  expect((await t.samReads()).mine).toBeNull();
});
