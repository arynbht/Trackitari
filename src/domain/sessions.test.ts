import { describe, expect, test } from "vitest";
import { sessionsFrom, type Commit } from "./sessions";

const RULES = { gap: 90, lead: 30 };

const commit = (minute: number, more: Partial<Commit> = {}): Commit => ({
  projectId: "booking",
  minute,
  title: `Work at ${minute}`,
  place: "harbor-booking",
  source: "commits",
  ...more,
});

const times = (stretches: { start: number; end: number }[]) => stretches.map(({ start, end }) => [start, end]);
const from = (commits: Commit[], taken: { start: number; end: number }[] = []) =>
  times(sessionsFrom(commits, taken, RULES));

describe("when the work was", () => {
  test("commits close together are one stretch, from half an hour before the first to the last", () => {
    expect(from([commit(600), commit(690), commit(640)])).toEqual([[570, 690]]);
  });

  test("a gap of more than 90 minutes starts another stretch", () => {
    expect(from([commit(600), commit(691)])).toEqual([
      [570, 600],
      [661, 691],
    ]);
  });

  test("a stretch never starts before the day does", () => {
    expect(from([commit(20)])).toEqual([[0, 20]]);
  });

  test("time already logged is cut away", () => {
    expect(from([commit(600), commit(660), commit(720)], [{ start: 630, end: 690 }])).toEqual([
      [570, 630],
      [690, 720],
    ]);
  });

  test("less than 10 minutes left over is dropped, and 10 are kept", () => {
    expect(from([commit(600)], [{ start: 579, end: 600 }])).toEqual([]);
    expect(from([commit(600)], [{ start: 580, end: 600 }])).toEqual([[570, 580]]);
  });

  test("two projects never get the same minute, and the one that started first keeps it", () => {
    const other = { projectId: "dispatch" };
    expect(from([commit(620, other), commit(600), commit(660)])).toEqual([[570, 660]]);
    expect(from([commit(600), commit(620, other)])).toEqual([
      [570, 600],
      [600, 620],
    ]);
  });

  test("another project's commit in between doesn't split a stretch", () => {
    const stretches = sessionsFrom([commit(600), commit(640, { projectId: "dispatch" }), commit(680)], [], RULES);
    expect(stretches).toMatchObject([{ projectId: "booking", start: 570, end: 680 }]);
  });
});

describe("what a stretch is from", () => {
  const about = (commits: Commit[]) => sessionsFrom(commits, [], RULES)[0];
  const titled = (...titles: string[]) => titles.map((title, i) => commit(600 + i, { title }));

  test("it counts the commits and names where they went", () => {
    expect(about(titled("A", "B", "C"))).toMatchObject({
      label: "3 commits to harbor-booking",
      source: "commits",
      projectId: "booking",
    });
    expect(about(titled("A"))?.label).toBe("1 commit to harbor-booking");
    expect(about([commit(600, { projectId: null, place: "" })])?.label).toBe("1 commit");
    const two = [commit(600), commit(610), commit(620, { place: "harbor-site" })];
    expect(about(two)?.label).toBe("2 commits to harbor-booking and 1 to harbor-site");
    expect(about(two.map((one) => ({ ...one, source: "claude_code" as const })))?.label).toBe(
      "Claude Code in harbor-booking and harbor-site",
    );
  });

  test("the note is the commit titles without prefixes, merges or repeats", () => {
    const stretch = about(
      titled(
        "feat(booking): Hold a slot",
        "fix!: Release held slots",
        "Merge branch 'main' into holds",
        "Merge remote-tracking branches 'origin/a' and 'origin/b'",
        "Merge pull request #4 from pike/holds",
        "chore: hold a slot",
        "Note: ask the front desk",
      ),
    );
    expect(stretch?.note).toBe("Hold a slot, Release held slots, Note: ask the front desk");
  });

  test("the note stops at whole titles within 200 characters", () => {
    const long = (letter: string) => letter.repeat(90);
    expect(about(titled(long("a"), long("b"), long("c")))?.note).toBe(`${long("a")}, ${long("b")}`);
  });

  test("one title longer than 200 characters is cut short", () => {
    const note = about(titled("x".repeat(300)))?.note;
    expect(note).toBe(`${"x".repeat(199)}…`);
  });
});
